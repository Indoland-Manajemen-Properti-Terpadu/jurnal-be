/* Mongoose documents are updated together inside the approval transaction. */
/* eslint-disable no-param-reassign */
const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { priceChangePolicyError } = require('../purchase/purchase.receiptPolicy');
const { allocate } = require('../purchase/purchase.calc');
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
const { goodsValueOf } = require('../goodsReceipt/goodsReceipt.cost');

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
      const requested = (data.items || []).map((line) => {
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
      const nextFreight =
        data.freightAmount !== undefined ? round(Number(data.freightAmount), precision) : Number(order.freightAmount || 0);
      const freightChanged = data.freightAmount !== undefined && nextFreight !== Number(order.freightAmount);
      const stopsChanged =
        data.shippingStops !== undefined && Number(data.shippingStops) !== Number(order.shippingStops || 1);
      const totalQuantity = order.items
        .filter((item) => !item.billOnly && item.kind !== 'SERVICE')
        .reduce((sum, item) => sum + item.quantity, 0);
      if (
        stopsChanged &&
        (data.freightAmount === undefined || Number(data.shippingStops) > Math.min(24, Math.floor(totalQuantity)))
      )
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          'Perubahan tahap ongkir wajib menyertakan total ongkir PO dan tidak boleh melebihi total kuantitas barang/maksimum24'
        );
      if ((freightChanged || stopsChanged) && !order.freightSeparate)
        throw new ApiError(httpStatus.CONFLICT, 'Perubahan ongkir legacy tidak didukung');
      const impact =
        Math.abs(nextFreight - Number(order.freightAmount)) +
        items.reduce((sum, item) => sum + Math.abs(item.newUnitPrice - item.previousUnitPrice) * item.approvalQty, 0);
      if (items.length === 0 && !freightChanged && !stopsChanged)
        throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ada baris PO/SPK tersisa untuk diubah');
      const approvalPlan = await approvalService.getPlanFor(site, APPROVAL_KEY, impact);
      const [change] = await PurchaseOrderPriceChange.create(
        [
          {
            site,
            purchaseOrder: order._id,
            reason: data.reason,
            ...(stopsChanged
              ? { previousShippingStops: order.shippingStops || 1, newShippingStops: Number(data.shippingStops) }
              : {}),
            ...(freightChanged ? { previousFreightAmount: order.freightAmount, newFreightAmount: nextFreight } : {}),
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
    signed.set(String(account), {
      account,
      amount: round(Number((signed.get(String(account)) || {}).amount || 0) + amount, 2),
    });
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
  const changedItems = change.items.map((changeItem) => {
    const item = order.items.id(changeItem.purchaseOrderItem);
    if (!item) throw new ApiError(httpStatus.CONFLICT, 'Item PO/SPK perubahan harga tidak ditemukan');
    return item;
  });
  const itemAccounts = await resolveItemAccounts(changedItems, site, session);
  const entries = change.items.map((changeItem, index) => {
    const item = changedItems[index];
    const previous = previousAccrualByItem.get(String(item._id)) || item;
    const adjustment = order.freightSeparate
      ? (() => {
          const quantity = Math.max(0, Number(previous.receivedQty || 0) - Number(previous.clearedQty || 0));
          const basis = item.billingBasis || item;
          const target = basis.quantity > 0 ? goodsValueOf(basis, quantity, itemAccounts[index].isInventory) : 0;
          const goodsOutstanding = round(
            Number(previous.accruedAmount || 0) -
              Number(previous.accrualClearedAmount || 0) -
              Number(previous.freightAccrued || 0) +
              Number(previous.freightCleared || 0),
            2
          );
          return { qty: quantity, amount: round(target - goodsOutstanding, 2) };
        })()
      : unbilledPriceAdjustmentOf(item, previous, { capitalizeDiscount: itemAccounts[index].isInventory });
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

/** Rebuild the locked balances from source documents, including pre-ledger invoices. */
const freightBalances = async (order, site, session) => {
  const receipts = await GoodsReceipt.find({ site, purchaseOrder: order._id, status: { $in: ['POSTED', 'VOID'] } })
    .setOptions({ autopopulate: false })
    .session(session)
    .lean();
  const physical = receipts
    .filter((receipt) => receipt.kind === 'GOODS' && receipt.postedAt)
    .sort((one, two) => String(one._id).localeCompare(String(two._id)));
  const stops = Number(order.shippingStops || 1);
  const tariff = round(Number(order.freightAmount || 0) / stops, 2);
  // Persist pre-ledger receipt identity against the old approved PO before any total/stops amendment.
  // eslint-disable-next-line no-restricted-syntax
  for (const [index, receipt] of physical.entries()) {
    if (receipt.freightAllowance === undefined) {
      const allowance =
        index < stops ? Math.max(0, Math.min(tariff, round(Number(order.freightAmount || 0) - tariff * index, 2))) : 0;
      // eslint-disable-next-line no-await-in-loop
      await GoodsReceipt.updateOne(
        { _id: receipt._id, site },
        { $set: { freightOrdinal: index + 1, freightAllowance: allowance } },
        { session }
      );
    }
  }
  const bills = await PurchaseBill.find({ site, purchaseOrders: order._id, status: { $nin: ['DRAFT', 'VOID'] } })
    .setOptions({ autopopulate: false })
    .session(session)
    .lean();
  if (bills.some((bill) => bill.freightSeparate !== true))
    throw new ApiError(httpStatus.CONFLICT, 'Alokasi ongkir faktur legacy tidak dapat direvisi');
  const balances = new Map(order.items.map((item) => [String(item._id), { accrued: 0, billed: 0, cleared: 0 }]));
  receipts.forEach((receipt) =>
    receipt.items.forEach((line) => {
      const value = balances.get(String(line.purchaseOrderItem));
      if (value && receipt.status === 'POSTED') value.accrued += Number(line.freightAmount || 0);
    })
  );
  // Sequential source snapshots share the same approval transaction.
  // eslint-disable-next-line no-restricted-syntax
  for (const bill of bills) {
    const saved = (bill.shippingAllocations || []).filter((row) => String(row.poId) === String(order._id));
    const allocations = saved.length
      ? saved
      : (bill.shipping || [])
          .filter((row) => String(row.poId) === String(order._id))
          .flatMap((row) =>
            freightShares(order, row.amount)
              .filter((share) => share.item)
              .map((share) => ({ itemId: share.item._id, amount: share.amount }))
          );
    if (!saved.length && allocations.length) {
      // Before #10566 repricing was prohibited after receipt/billing, so original weights are recoverable.
      // eslint-disable-next-line no-await-in-loop
      await PurchaseBill.updateOne(
        { _id: bill._id, site },
        { $push: { shippingAllocations: { $each: allocations.map((row) => ({ ...row, poId: order._id })) } } },
        { session }
      );
    }
    allocations.forEach((row) => {
      const value = balances.get(String(row.itemId));
      if (value) value.billed += row.amount;
    });
    (bill.shippingClearings || [])
      .filter((row) => String(row.poId) === String(order._id))
      .forEach((row) => {
        const value = balances.get(String(row.itemId));
        if (value) value.cleared += row.amount;
      });
  }
  return { balances, bills };
};

const applyApprovedPrices = async (change, order, site, actor, session) => {
  const policyError = priceChangePolicyError(order);
  if (policyError) throw new ApiError(httpStatus.CONFLICT, policyError);
  if (change.newFreightAmount !== undefined && Number(change.previousFreightAmount) !== Number(order.freightAmount))
    throw new ApiError(httpStatus.CONFLICT, 'Total ongkir PO berubah sejak pengajuan; ajukan ulang');
  if (change.newShippingStops !== undefined && Number(change.previousShippingStops) !== Number(order.shippingStops || 1))
    throw new ApiError(httpStatus.CONFLICT, 'Tahap ongkir berubah sejak pengajuan; ajukan ulang');
  const originalItems = new Map(order.items.map((item) => [String(item._id), item.toObject()]));
  const ledger = order.freightSeparate ? await freightBalances(order, site, session) : null;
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
      amount: item.amount,
      quantity: item.quantity,
      freightAccrued: ledger ? ledger.balances.get(String(item._id)).accrued : 0,
      freightCleared: ledger ? ledger.balances.get(String(item._id)).cleared : 0,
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
      freightAmount: change.newFreightAmount !== undefined ? change.newFreightAmount : order.freightAmount,
      withholdingType: order.withholdingType,
      withholdingValue: order.withholdingValue,
    },
    site
  );
  if (order.freightSeparate) {
    const precision = await common.getPrecision(site);
    const scheduled = order.items.some((item) => item.billOnly || (item.schedule && item.schedule.retentionAmount > 0));
    const repriceOpen = !scheduled && change.items.length > 0;
    const priorLines = ledger.bills
      .flatMap((bill) => bill.items || [])
      .filter((line) => String(line.purchaseOrder) === String(order._id));
    const openInputs = repriceOpen
      ? priced.items
          .map((item) => ({
            ...item,
            quantity: Math.max(
              0,
              item.quantity -
                priorLines
                  .filter((line) => String(line.purchaseOrderItem) === String(item._id))
                  .reduce((sum, line) => sum + line.quantity, 0)
            ),
            taxRules: item.taxDetails || [],
            retentionAmount: 0,
          }))
          .filter((item) => item.quantity > 0)
      : [];
    const openPriced = openInputs.length
      ? await common.priceDocument(
          {
            items: openInputs,
            isPriceIncludeTax: order.isPriceIncludeTax,
            discountType: order.discountType,
            discountValue:
              order.discountType === 'nominal'
                ? Math.max(
                    0,
                    Number(order.discountValue || 0) -
                      priorLines.reduce((sum, line) => sum + Number(line.discountAmount || 0), 0)
                  )
                : order.discountValue,
            freightAmount: 0,
          },
          site
        )
      : { items: [] };
    const basisById = new Map(openPriced.items.map((item) => [String(item._id), item]));
    const locked = priced.items.map((item) => {
      const balance = ledger.balances.get(String(item._id));
      item.freightAccruedAmount = round(balance.accrued, precision);
      item.freightBilledAmount = round(balance.billed, precision);
      return round(Math.max(balance.accrued, balance.billed), precision);
    });
    const hasGoods = priced.items.some((item) => !item.billOnly && item.kind !== 'SERVICE');
    const floor = round(
      hasGoods
        ? locked.reduce((sum, value) => sum + value, 0)
        : ledger.bills.reduce(
            (sum, bill) =>
              sum +
              (bill.shipping || [])
                .filter((row) => String(row.poId) === String(order._id))
                .reduce((value, row) => value + row.amount, 0),
            0
          ),
      precision
    );
    const future = priced.items.map((item) => {
      if (item.billOnly || item.kind === 'SERVICE') return 0;
      const basis = basisById.get(String(item._id)) || item;
      const consumed = order.withReceipt === false ? Number(item.billedQty || 0) : Number(item.receivedQty || 0);
      return basis.quantity > 0
        ? (Math.max(0, item.quantity - consumed) * Math.max(0, basis.amount - basis.discountAmount)) / basis.quantity
        : 0;
    });
    const left = round(priced.freightAmount - floor, precision);
    if (left < 0)
      throw new ApiError(
        httpStatus.CONFLICT,
        'Total ongkir baru di bawah alokasi aktif yang sudah dibukukan; perlu keputusan koreksi akun/tanggal dan faktur'
      );
    if (
      hasGoods &&
      left > 0 &&
      !future.some((value) => value > 0) &&
      Number(priced.freightAmount) !== Number(order.freightAmount)
    )
      throw new ApiError(
        httpStatus.CONFLICT,
        'Seluruh barang sudah diterima; perubahan ongkir memerlukan keputusan penyesuaian perolehan/Belum Ditagih'
      );
    const shares = future.some((value) => value > 0)
      ? allocate(left, future, precision)
      : priced.items.map((item, index) => Math.max(0, Number(order.items[index].freightAmount || 0) - locked[index]));
    priced.items.forEach((item, index) => {
      item.freightAmount = round(locked[index] + shares[index], precision);
    });
    // A new revision prices only remaining quantities. Historical invoice DPP/taxes stay immutable.
    const revisedIds = new Set(basisById.keys());
    const before = { amount: 0, discount: 0, tax: 0 };
    priced.items.forEach((item) => {
      if (!revisedIds.has(String(item._id))) {
        const original = originalItems.get(String(item._id));
        if (
          original.priceRevision > 0 ||
          (repriceOpen && priorLines.some((line) => String(line.purchaseOrderItem) === String(item._id)))
        ) {
          before.amount += item.amount - original.amount;
          before.discount += item.discountAmount - original.discountAmount;
          before.tax += item.taxAmount - original.taxAmount;
          ['amount', 'discountAmount', 'taxAmount', 'taxDetails'].forEach((field) => {
            item[field] = original[field];
          });
        }
        return;
      }
      const old = order.items.id(item._id);
      const prior = ledger.bills
        .flatMap((bill) => bill.items || [])
        .filter((line) => String(line.purchaseOrderItem) === String(item._id));
      const basis = basisById.get(String(item._id));
      item.priceRevision = Number(old.priceRevision || 0) + 1;
      item.billingBasis = {
        quantity: basis.quantity,
        amount: basis.amount,
        discountAmount: basis.discountAmount,
        taxDetails: basis.taxDetails,
        schedule: { retentionAmount: 0 },
      };
      before.amount += item.amount;
      before.discount += item.discountAmount;
      before.tax += item.taxAmount;
      item.amount = round(item.billingBasis.amount + prior.reduce((sum, line) => sum + line.amount, 0), precision);
      item.discountAmount = round(
        item.billingBasis.discountAmount + prior.reduce((sum, line) => sum + Number(line.discountAmount || 0), 0),
        precision
      );
      item.taxDetails = item.billingBasis.taxDetails.map((tax) => ({
        ...tax,
        dppAmount: round(
          tax.dppAmount +
            prior.reduce(
              (sum, line) =>
                sum +
                (line.taxDetails || [])
                  .filter((detail) => String(detail.tax) === String(tax.tax) && detail.impact === tax.impact)
                  .reduce((value, detail) => value + Number(detail.dppAmount || 0), 0),
              0
            ),
          precision
        ),
        amount: round(
          tax.amount +
            prior.reduce(
              (sum, line) =>
                sum +
                (line.taxDetails || [])
                  .filter((detail) => String(detail.tax) === String(tax.tax) && detail.impact === tax.impact)
                  .reduce((value, detail) => value + detail.amount, 0),
              0
            ),
          precision
        ),
      }));
      item.taxAmount = round(
        item.taxDetails.reduce((sum, tax) => sum + tax.amount, 0),
        precision
      );
      before.amount -= item.amount;
      before.discount -= item.discountAmount;
      before.tax -= item.taxAmount;
    });
    priced.subtotal = round(priced.subtotal - before.amount, precision);
    priced.discountAmount = round(priced.discountAmount - before.discount, precision);
    priced.taxAmount = round(priced.taxAmount - before.tax, precision);
    priced.total = round(priced.total - before.amount + before.discount - before.tax, precision);
    priced.finalAmount = round(priced.total - (priced.withholdingAmount || 0), precision);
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
  if (change.newShippingStops !== undefined) order.shippingStops = change.newShippingStops;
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
