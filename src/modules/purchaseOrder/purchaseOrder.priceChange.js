/* Mongoose documents are updated together inside the approval transaction. */
/* eslint-disable no-param-reassign */
const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { priceChangePolicyError } = require('../purchase/purchase.receiptPolicy');
const { freightShares } = require('../purchase/purchase.freight');
const { round } = require('../../utils/math');
const { PurchaseOrder } = require('./purchaseOrder.model');
const { PurchaseOrderPriceChange } = require('./purchaseOrderPriceChange.model');
const { PO_BILLABLE_STATUSES } = require('./purchaseOrder.constant');
const common = require('../purchase/purchase.common');
const approvalService = require('../approval/approval.service');
const approvalEngine = require('../approval/approval.engine');
const { resolveItemAccounts } = require('../purchase/purchaseAccounts');
const journalService = require('../journal/journal.service');
const { JOURNAL_SOURCE } = require('../purchase/purchase.constant');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { GoodsReceipt } = require('../goodsReceipt/goodsReceipt.model');
const { advanceAmountOfPriced } = require('../paymentTerm/paymentTerm.schedule');
const { unbilledPriceAdjustmentOf } = require('./purchaseOrder.priceChange.calc');

const APPROVAL_KEY = 'PURCHASE_PRICE_CHANGE';
const PRICE_CHANGE_STATUS = { PENDING: 'PENDING_APPROVAL', APPROVED: 'APPROVED', REJECTED: 'REJECTED' };
const actorIdOf = (actor) => (typeof actor === 'string' ? actor : actor && (actor.id || actor._id));

const getOrder = async (orderId, site, session) => {
  const order = await PurchaseOrder.findOne({ _id: orderId, site }).session(session || null);
  if (!order) throw new ApiError(httpStatus.NOT_FOUND, 'PO/SPK tidak ditemukan');
  return order;
};

const getChange = async (changeId, site, session) => {
  const change = await PurchaseOrderPriceChange.findOne({ _id: changeId, site }).session(session || null);
  if (!change) throw new ApiError(httpStatus.NOT_FOUND, 'Pengajuan perubahan harga tidak ditemukan');
  return change;
};

const hasPendingPriceChange = (orderId, site) =>
  PurchaseOrderPriceChange.findOne({ site, purchaseOrder: orderId, status: PRICE_CHANGE_STATUS.PENDING }).lean();

const viewOf = (change, actor, segregation) => ({
  ...change.toJSON(),
  ...approvalEngine.approvalView(change, actor, { segregation }),
});

const createPriceChange = async (orderId, data, site, actor) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const order = await getOrder(orderId, site, session);
      const policyError = priceChangePolicyError(order);
      if (policyError) throw new ApiError(httpStatus.CONFLICT, policyError);
      if (!PO_BILLABLE_STATUSES.includes(order.status)) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'PO/SPK belum bisa ditagih atau sudah dibatalkan');
      }
      if (
        await PurchaseOrderPriceChange.exists({
          site,
          purchaseOrder: order._id,
          status: PRICE_CHANGE_STATUS.PENDING,
        }).session(session)
      ) {
        throw new ApiError(httpStatus.CONFLICT, 'Perubahan harga PO/SPK ini masih menunggu persetujuan');
      }
      // A draft bill keeps the old PO price on its lines. Resolve it before changing the order price.
      if (await PurchaseBill.exists({ site, status: 'DRAFT', 'items.purchaseOrder': order._id }).session(session)) {
        throw new ApiError(
          httpStatus.CONFLICT,
          'Selesaikan atau batalkan draf faktur dari PO/SPK ini sebelum mengajukan perubahan harga'
        );
      }
      const seen = new Set();
      const requested = data.items.map((line) => {
        const key = String(line.purchaseOrderItem);
        if (seen.has(key)) throw new ApiError(httpStatus.BAD_REQUEST, 'Item PO/SPK yang sama tidak boleh diajukan dua kali');
        seen.add(key);
        const item = order.items.id(line.purchaseOrderItem);
        if (!item) throw new ApiError(httpStatus.BAD_REQUEST, 'Item PO/SPK tidak ditemukan');
        if (Number(line.newUnitPrice) === Number(item.unitPrice)) {
          throw new ApiError(httpStatus.BAD_REQUEST, `Harga ${item.description} belum berubah`);
        }
        if (Number(item.unitPrice) <= 0) {
          throw new ApiError(
            httpStatus.BAD_REQUEST,
            `Harga ${item.description} harus lebih dari nol sebelum perubahan harga dapat dihitung`
          );
        }
        const remaining = Math.max(0, Number(item.quantity) - Number(item.billedQty || 0));
        if (remaining <= 0) throw new ApiError(httpStatus.BAD_REQUEST, `${item.description} sudah seluruhnya difaktur`);
        return { item, newUnitPrice: Number(line.newUnitPrice), ratio: Number(line.newUnitPrice) / Number(item.unitPrice) };
      });
      const precision = await common.getPrecision(site);
      const ratioOfSource = new Map();
      requested.forEach(({ item, ratio }) => {
        const sourceKey = item.requestItem ? String(item.requestItem) : String(item._id);
        const existingRatio = ratioOfSource.get(sourceKey);
        if (existingRatio !== undefined && Math.abs(existingRatio - ratio) > 0.000001) {
          throw new ApiError(
            httpStatus.BAD_REQUEST,
            'Perubahan harga untuk termin dari item yang sama harus memakai persentase yang sama'
          );
        }
        ratioOfSource.set(sourceKey, ratio);
      });
      const itemsById = new Map();
      requested.forEach(({ item, newUnitPrice, ratio }) => {
        const sourceKey = item.requestItem ? String(item.requestItem) : String(item._id);
        const siblings = item.requestItem
          ? order.items.filter((candidate) => String(candidate.requestItem || '') === sourceKey)
          : [item];
        siblings.forEach((candidate) => {
          const remaining = Math.max(0, Number(candidate.quantity) - Number(candidate.billedQty || 0));
          if (remaining <= 0) return;
          const previousUnitPrice = Number(candidate.unitPrice);
          const candidateNewPrice =
            String(candidate._id) === String(item._id) ? newUnitPrice : round(previousUnitPrice * ratio, precision);
          if (candidateNewPrice === previousUnitPrice) return;
          itemsById.set(String(candidate._id), {
            purchaseOrderItem: candidate._id,
            previousUnitPrice,
            newUnitPrice: candidateNewPrice,
            unbilledQty: remaining,
            unbilledReceivedQty: Math.max(0, Number(candidate.receivedQty || 0) - Number(candidate.clearedQty || 0)),
            approvalQty: remaining,
          });
        });
      });
      const items = [...itemsById.values()];
      const impact = items.reduce(
        (sum, item) => sum + Math.abs(item.newUnitPrice - item.previousUnitPrice) * item.approvalQty,
        0
      );
      if (items.length === 0) throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ada baris PO/SPK tersisa untuk diubah');
      const approvalPlan = await approvalService.getPlanFor(site, APPROVAL_KEY, impact);
      const [change] = await PurchaseOrderPriceChange.create(
        [
          {
            site,
            purchaseOrder: order._id,
            reason: data.reason,
            vendorInvoiceNumber: data.vendorInvoiceNumber || '',
            vendorInvoiceTotal: data.vendorInvoiceTotal,
            items: items.map(({ approvalQty, ...item }) => item),
            status: PRICE_CHANGE_STATUS.PENDING,
            createdBy: actor.id || actor._id,
            updatedBy: actor.id || actor._id,
          },
        ],
        { session }
      );
      approvalEngine.submitForApproval(change, approvalPlan);
      await change.save({ session });
      result = change;
      logger.info('Perubahan harga PO/SPK diajukan', {
        id: change.id,
        purchaseOrder: order.transactionNumber,
        createdBy: String(actor.id || actor._id),
      });
    });
    return result;
  } finally {
    await session.endSession();
  }
};

const postPriceAdjustmentEntries = async ({ entries, order, site, actor, session, sourceId, notes, date = new Date() }) => {
  const affected = entries.filter((entry) => entry.qty > 0 && entry.amount !== 0);
  if (affected.length === 0) return null;

  await common.assertPeriodOpen(date, site);
  const itemAccounts = await resolveItemAccounts(
    affected.map(({ item }) => ({ product: item.product, account: item.account, tax: null, taxAmount: 0 })),
    site,
    session
  );
  const unbilledAccount = await common.getMappedAccount(site, 'purchase_unbilled_payable');
  const inventoryAdjustmentAccount = affected.some((_, i) => itemAccounts[i].isInventory)
    ? await common.getMappedAccount(site, 'purchase_inventory_adjustment')
    : null;
  const signed = new Map();
  const post = (account, amount) =>
    signed.set(String(account), { account, amount: round((signed.get(String(account)) || {}).amount + amount, 2) });
  affected.forEach(({ amount }, index) => {
    const costAccount = itemAccounts[index].isInventory ? inventoryAdjustmentAccount : itemAccounts[index].expenseAccount;
    post(costAccount, amount);
    post(unbilledAccount, -amount);
  });
  const transactionDetail = [...signed.values()]
    .filter((entry) => entry.amount !== 0)
    .map(({ account, amount }) => ({
      account,
      description: `Penyesuaian harga ${order.transactionNumber}`,
      debit: amount > 0 ? amount : 0,
      credit: amount < 0 ? -amount : 0,
    }));
  if (transactionDetail.length === 0) return null;
  await assertPostableAccounts(transactionDetail.map((line) => line.account));
  const journal = await journalService.createJournalTransaction(
    {
      site,
      transactionDate: date,
      notes,
      transactionDetail,
      sourceType: `${JOURNAL_SOURCE.RECEIPT}_PRICE_CHANGE`,
      sourceId,
    },
    session,
    actorIdOf(actor)
  );
  affected.forEach(({ item, amount }) => {
    item.accruedAmount = round((item.accruedAmount || 0) + amount, 2);
    if (item.accruedAmount < (item.accrualClearedAmount || 0)) {
      throw new ApiError(httpStatus.CONFLICT, `Saldo penerimaan ${item.description} tidak cukup untuk penyesuaian harga`);
    }
  });
  return journal;
};

const priceAdjustmentJournal = async (change, order, site, actor, session, previousAccrualByItem) => {
  const receipts = await GoodsReceipt.find({
    site,
    purchaseOrder: order._id,
    status: 'POSTED',
    'items.purchaseOrderItem': { $in: change.items.map((item) => item.purchaseOrderItem) },
  })
    .setOptions({ autopopulate: false })
    .select('transactionNumber')
    .lean();
  const receiptNumbers = [...new Set(receipts.map((receipt) => receipt.transactionNumber))];
  const entries = change.items.map((changeItem) => {
    const item = order.items.id(changeItem.purchaseOrderItem);
    if (!item) throw new ApiError(httpStatus.CONFLICT, 'Item PO/SPK perubahan harga tidak ditemukan');
    const previous = previousAccrualByItem.get(String(item._id)) || item;
    const adjustment = unbilledPriceAdjustmentOf(item, previous);
    changeItem.unbilledReceivedQty = adjustment.qty;
    return { item, ...adjustment };
  });
  return postPriceAdjustmentEntries({
    entries,
    order,
    site,
    actor,
    session,
    sourceId: change._id,
    notes: `Penyesuaian harga ${order.transactionNumber}${
      receiptNumbers.length ? `; penerimaan ${receiptNumbers.join(', ')}` : ''
    }`,
  });
};

const applyApprovedPrices = async (change, order, site, actor, session) => {
  const policyError = priceChangePolicyError(order);
  if (policyError) throw new ApiError(httpStatus.CONFLICT, policyError);
  const previousAccrualByItem = new Map();
  change.items.forEach((line) => {
    const item = order.items.id(line.purchaseOrderItem);
    if (!item || Number(item.unitPrice) !== Number(line.previousUnitPrice)) {
      throw new ApiError(
        httpStatus.CONFLICT,
        'Harga PO/SPK berubah setelah pengajuan dibuat; ajukan perubahan harga kembali'
      );
    }
    previousAccrualByItem.set(String(item._id), {
      receivedQty: item.receivedQty,
      clearedQty: item.clearedQty,
      accruedAmount: item.accruedAmount,
      accrualClearedAmount: item.accrualClearedAmount,
    });
    item.unitPrice = line.newUnitPrice;
  });
  const priced = await common.priceDocument(
    {
      items: order.items.map((item) => ({
        ...item.toObject(),
        taxRules: (item.taxDetails || []).map((detail) => ({
          name: detail.name,
          tax: detail.tax,
          account: detail.account,
          rate: detail.rate,
          dppNumerator: detail.dppNumerator,
          dppDenominator: detail.dppDenominator,
          impact: detail.impact,
        })),
      })),
      isPriceIncludeTax: order.isPriceIncludeTax,
      discountType: order.discountType,
      discountValue: order.discountValue,
      freightAmount: order.freightAmount,
      withholdingType: order.withholdingType,
      withholdingValue: order.withholdingValue,
    },
    site
  );
  if (order.freightSeparate) {
    priced.items.forEach((item) => {
      item.freightAmount = 0;
    });
    freightShares({ items: priced.items }, order.freightAmount, await common.getPrecision(site)).forEach(
      ({ item, amount }) => {
        if (item) item.freightAmount = amount;
      }
    );
  }
  order.items = priced.items;
  const retentionPercent =
    order.termSnapshot && order.termSnapshot.hasRetention ? Number(order.termSnapshot.retentionPercent) || 0 : 0;
  const precision = await common.getPrecision(site);
  if (retentionPercent > 0) {
    change.items.forEach((line) => {
      const item = order.items.id(line.purchaseOrderItem);
      if (item && item.schedule && item.schedule.kind === 'TERM') {
        const priceDelta = (Number(line.newUnitPrice) - Number(line.previousUnitPrice)) * Number(item.quantity || 0);
        item.schedule.retentionAmount = Math.max(
          0,
          round((item.schedule.retentionAmount || 0) + (priceDelta * retentionPercent) / 100, precision)
        );
      }
    });
  }
  [
    'subtotal',
    'discountType',
    'discountValue',
    'discountAmount',
    'freightAmount',
    'taxAmount',
    'total',
    'withholdingType',
    'withholdingValue',
    'withholdingAmount',
    'finalAmount',
  ].forEach((field) => {
    if (priced[field] !== undefined) order[field] = priced[field];
  });
  order.advanceAmount = advanceAmountOfPriced(priced, order.termSnapshot, precision);
  order.retention = order.retention || {};
  order.retention.totalAmount = round(
    order.items.reduce((sum, item) => sum + ((item.schedule && item.schedule.retentionAmount) || 0), 0),
    precision
  );
  const journal = await priceAdjustmentJournal(change, order, site, actor, session, previousAccrualByItem);
  if (journal) change.journalTransaction = journal._id;
  order.updatedBy = actorIdOf(actor);
  change.status = PRICE_CHANGE_STATUS.APPROVED;
  change.updatedBy = actorIdOf(actor);
};

const decidePriceChange = async (changeId, data, site, actor, reject = false) => {
  const session = await mongoose.startSession();
  try {
    let change;
    await session.withTransaction(async () => {
      change = await getChange(changeId, site, session);
      if (change.status !== PRICE_CHANGE_STATUS.PENDING) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Pengajuan perubahan harga sudah diputuskan');
      }
      if (change.approvalStage !== data.approvalStage) {
        throw new ApiError(httpStatus.CONFLICT, 'Tahap persetujuan sudah berubah; muat ulang pengajuan');
      }
      const order = await getOrder(change.purchaseOrder, site, session);
      const segregation = await common.getSegregationOfDuties(site);
      if (reject) {
        const rejectedApprovalStage = change.approvalStage;
        const priorApprovals = (change.approvals || []).map((approval) =>
          typeof approval.toObject === 'function' ? approval.toObject() : approval
        );
        approvalEngine.recordRejection(change, actor, data.reason, { segregation });
        // Keep earlier approvals so a rejected price change retains its full decision trail.
        change.approvals = priorApprovals;
        change.rejectedApprovalStage = rejectedApprovalStage;
        change.status = PRICE_CHANGE_STATUS.REJECTED;
        change.updatedBy = actorIdOf(actor);
      } else {
        const finalApproval = approvalEngine.recordApproval(change, actor, data.note || '', { segregation });
        change.updatedBy = actor.id || actor._id;
        if (finalApproval) await applyApprovedPrices(change, order, site, actor, session);
        await order.save({ session });
      }
      await change.save({ session });
      logger.info(reject ? 'Perubahan harga PO/SPK ditolak' : 'Persetujuan perubahan harga PO/SPK dicatat', {
        id: change.id,
        purchaseOrder: order.transactionNumber,
        by: String(actorIdOf(actor)),
      });
    });
    return change;
  } finally {
    await session.endSession();
  }
};

const getPriceChanges = async (site, query = {}, actor) => {
  const filter = { site };
  if (query.status) filter.status = query.status;
  if (query.purchaseOrder) filter.purchaseOrder = query.purchaseOrder;
  const [result, segregation] = await Promise.all([
    PurchaseOrderPriceChange.paginate(filter, {
      page: query.page,
      limit: query.limit,
      sortBy: 'createdAt:desc',
      autopopulate: false,
    }),
    common.getSegregationOfDuties(site),
  ]);
  const orderIds = [...new Set(result.results.map((change) => String(change.purchaseOrder)))];
  const orders = await PurchaseOrder.find({ _id: { $in: orderIds }, site })
    .setOptions({ autopopulate: false })
    .select('_id transactionNumber')
    .lean();
  const orderOf = new Map(orders.map((order) => [String(order._id), order]));
  result.results = result.results.map((change) => ({
    ...viewOf(change, actor, segregation),
    purchaseOrderRef: (() => {
      const order = orderOf.get(String(change.purchaseOrder));
      return order ? { id: String(order._id), transactionNumber: order.transactionNumber } : null;
    })(),
  }));
  return result;
};

const getPriceChangeHistory = async (orderId, site, actor) => {
  const [changes, segregation, order, precision] = await Promise.all([
    PurchaseOrderPriceChange.find({ site, purchaseOrder: orderId })
      .setOptions({ autopopulate: false })
      .populate({ path: 'createdBy', select: 'name' })
      .populate({ path: 'approvals.by', select: 'name' })
      .populate({ path: 'rejectedBy', select: 'name' })
      .sort({ createdAt: -1 }),
    common.getSegregationOfDuties(site),
    PurchaseOrder.findOne({ _id: orderId, site })
      .setOptions({ autopopulate: false })
      .select('transactionNumber items._id items.description')
      .lean(),
    common.getPrecision(site),
  ]);
  const itemOf = new Map((order?.items || []).map((item) => [String(item._id), item]));

  return changes.map((change) => {
    const view = viewOf(change, actor, segregation);
    return {
      ...view,
      items: view.items.map((line) => {
        const rawUnitPriceDelta = Number(line.newUnitPrice) - Number(line.previousUnitPrice);
        const unitPriceDelta = round(rawUnitPriceDelta, precision);
        const unbilledQty =
          line.unbilledQty !== undefined && line.unbilledQty !== null && Number.isFinite(Number(line.unbilledQty))
            ? Number(line.unbilledQty)
            : null;
        return {
          ...line,
          description: (itemOf.get(String(line.purchaseOrderItem)) || {}).description || 'Item PO/SPK',
          unitPriceDelta,
          unbilledQty,
          unbilledAmountImpact: unbilledQty === null ? null : round(rawUnitPriceDelta * unbilledQty, precision),
        };
      }),
      approvals: (view.approvals || []).map((approval) => {
        const level = (view.approvalPlan || [])[approval.level];
        const role = level && level.roles.find((candidate) => String(candidate.role) === String(approval.role));
        return { ...approval, roleName: (role && role.name) || '' };
      }),
      purchaseOrderRef: order ? { id: String(order._id), transactionNumber: order.transactionNumber } : null,
    };
  });
};

const getPendingPriceChange = async (orderId, site, actor) => {
  const history = await getPriceChangeHistory(orderId, site, actor);
  return history.find((change) => change.status === PRICE_CHANGE_STATUS.PENDING) || null;
};

module.exports = {
  APPROVAL_KEY,
  PRICE_CHANGE_STATUS,
  createPriceChange,
  decidePriceChange,
  getPriceChanges,
  getPriceChangeHistory,
  getPendingPriceChange,
  getChange,
  hasPendingPriceChange,
  postPriceAdjustmentEntries,
};
