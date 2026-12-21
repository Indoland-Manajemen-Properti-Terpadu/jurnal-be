/* Mongoose receipt snapshots are mutated inside the posting transaction. */
/* eslint-disable no-param-reassign */
const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const activity = require('../purchaseActivity/purchaseActivity.service');
const { ACTIVITY_ACTION, ACTIVITY_DOC_TYPE } = require('../purchaseActivity/purchaseActivity.constant');
const { round } = require('../../utils/math');
const { GoodsReceipt } = require('./goodsReceipt.model');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { BILL_STATUS } = require('../purchaseBill/purchaseBill.constant');
const {
  GR_STATUS,
  GR_DISPLAY_STATUS,
  GR_STATUS_FILTER_ALIASES,
  GR_KIND,
  GR_KIND_LABEL,
} = require('./goodsReceipt.constant');
const {
  roundQty,
  receiptDisplayStatusStages,
  receiptStatusFields,
  receiptStatusFieldsOf,
} = require('./goodsReceipt.status');
const { buildReceiptJournalLines } = require('./goodsReceipt.journal');
const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { PO_RECEIVABLE_STATUSES, PO_STATUS } = require('../purchaseOrder/purchaseOrder.constant');
const { isBillOnly, receivableLines } = require('../purchaseOrder/purchaseOrder.status');
const { advanceToRecognize } = require('../purchaseOrder/purchaseOrder.advance');
const { isPrepaidPhysicalItem, prepaidValueOf, prepaidBasisOf } = require('./goodsReceipt.cbd');
const { goodsReceiptBlockReason, receiptQuantityError } = require('../purchaseOrder/purchaseOrder.receipt');
const orderService = require('../purchaseOrder/purchaseOrder.service');
const { JOURNAL_SOURCE } = require('../purchase/purchase.constant');
const { proportionalAmount, allocate } = require('../purchase/purchase.calc');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const { resolveItemAccounts } = require('../purchase/purchaseAccounts');
const journalService = require('../journal/journal.service');
const engine = require('../approval/approval.engine');
const approvalService = require('../approval/approval.service');
const common = require('../purchase/purchase.common');
const { countStatus, listSummaryStages, emptyListSummary } = require('../purchase/purchase.listSummary');
const MediasModule = require('../medias');
const required = require('../purchase/purchase.required');
const { refsOf, pick } = require('../purchase/purchase.refs');
const { journalsOf } = require('../purchase/purchase.journals');
const { Warehouse } = require('../warehouse/warehouse.model');
const warehouseService = require('../warehouse/warehouse.service');
const settingService = require('../setting/setting.service');
const stockService = require('../stock/stock.service');
const { STOCK_SOURCE } = require('../stock/stock.constant');
const { paymentStagesForLines } = require('../purchase/paymentStage');

const { receiptQuantityFields } = require('./goodsReceipt.quantities');

const SORTABLE = ['transactionDate', 'createdAt', 'transactionNumber'];
// quantities may have decimals; compare them with a tolerance
const QTY_PRECISION = 4;
const APPROVAL_KEY = 'PURCHASE_RECEIPT_SERVICE';

const idOf = (value) => (value && value._id ? value._id : value) || null;
const qty = (value) => round(value || 0, QTY_PRECISION);

const getGoodsReceiptById = async (receiptId, site, { session } = {}) => {
  const doc = await GoodsReceipt.findOne({ _id: receiptId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Penerimaan tidak ditemukan');
  return doc;
};

/** Number of the order and of the bills of several receipts, by receipt id. */
const linksOf = async (receipts, site) => {
  const orderIds = [...new Set(receipts.map((receipt) => String(idOf(receipt.purchaseOrder))))];
  const [orders, bills, scheduleOrders] = await Promise.all([
    refsOf(
      'PurchaseOrder',
      receipts.map((r) => r.purchaseOrder),
      site
    ),
    PurchaseBill.find({ site, goodsReceipts: { $in: receipts.map((r) => r._id) }, status: { $ne: 'VOID' } })
      .setOptions({ autopopulate: false })
      .select('transactionNumber status goodsReceipts')
      .lean(),
    PurchaseOrder.find({ _id: { $in: orderIds }, site })
      .setOptions({ autopopulate: false })
      .select('transactionNumber termSnapshot.periodUnit items._id items.schedule items.quantity items.unit')
      .populate('items.unit')
      .lean(),
  ]);
  const scheduleOrdersById = new Map(scheduleOrders.map((order) => [String(order._id), order]));
  return new Map(
    receipts.map((r) => [
      String(r._id),
      {
        purchaseOrderRef: pick(orders, r.purchaseOrder),
        ...receiptQuantityFields(
          r.items,
          Object.fromEntries(
            (scheduleOrdersById.get(String(idOf(r.purchaseOrder)))?.items || []).map((item) => [String(item._id), item])
          )
        ),
        paymentStages: paymentStagesForLines(
          (r.items || []).map((item) => ({ ...(item.toJSON ? item.toJSON() : item), purchaseOrder: r.purchaseOrder })),
          scheduleOrdersById
        ),
        billRefs: bills
          .filter((b) => (b.goodsReceipts || []).some((id) => String(id) === String(r._id)))
          .map((b) => ({ id: String(b._id), transactionNumber: b.transactionNumber, status: b.status })),
      },
    ])
  );
};

const toView = async (doc, actor, site) => ({
  ...(await common.withApprovalView(doc, actor, site)),
  ...(await receiptStatusFieldsOf(doc, site)),
  documentLabel: GR_KIND_LABEL[doc.kind],
  ...(await linksOf([doc], site)).get(String(doc._id)),
  // the accrual journal (a BAPP has one only once approved), and its reversal when the receipt was voided
  journals: await journalsOf(
    [{ id: doc.journalTransaction, role: 'RECEIPT', label: `Akrual ${GR_KIND_LABEL[doc.kind] || 'penerimaan'}` }],
    site
  ),
});

const getOrder = async (orderId, site, session) => {
  const po = await PurchaseOrder.findOne({ _id: orderId, site }).session(session || null);
  if (!po) throw new ApiError(httpStatus.NOT_FOUND, 'Purchase order tidak ditemukan');
  return po;
};

/**
 * Check the lines of a receipt against the order and turn them into receipt lines. The accepted quantity of a
 * line plus its rejected quantity may not exceed what is still open (ordered - received - waiting in other BAPPs).
 */
const buildLines = (po, lines) => {
  const seen = new Set();
  const items = lines.map((line) => {
    const poItem = po.items.id(line.purchaseOrderItem);
    if (!poItem) throw new ApiError(httpStatus.BAD_REQUEST, 'Item tidak ada di PO/SPK');
    if (isBillOnly(poItem)) {
      throw new ApiError(httpStatus.BAD_REQUEST, `${poItem.description} tidak diterima lewat FPB/BAPP, langsung difaktur`);
    }
    if (seen.has(String(poItem._id))) throw new ApiError(httpStatus.BAD_REQUEST, 'Item PO/SPK tidak boleh dobel');
    seen.add(String(poItem._id));
    const open = qty(poItem.quantity - poItem.receivedQty - (poItem.pendingQty || 0));
    const quantityError = receiptQuantityError(line.receivedQty, line.rejectedQty, open, poItem.description || poItem._id);
    if (quantityError) throw new ApiError(httpStatus.BAD_REQUEST, quantityError);
    return {
      purchaseOrderItem: poItem._id,
      product: idOf(poItem.product),
      description: poItem.description,
      unit: idOf(poItem.unit),
      receivedQty: line.receivedQty,
      rejectedQty: line.rejectedQty || 0,
      accrualAmount: 0,
      billedQty: 0,
    };
  });
  if (!items.some((i) => i.receivedQty > 0)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Isi jumlah diterima minimal untuk satu item');
  }
  return items;
};

/** Value of the accepted lines at the order price (without tax and discount), for the BAPP approval amount. */
const valueOf = (po, items, precision) =>
  round(
    items.reduce((sum, line) => {
      const poItem = po.items.id(line.purchaseOrderItem);
      const prepaid = prepaidValueOf(po, poItem, line.receivedQty, precision);
      return sum + (prepaid || (poItem.amount * line.receivedQty) / poItem.quantity);
    }, 0),
    precision
  );

/**
 * Receive the lines on the order and post the accrual journal (Dr expense or inventory, Cr unbilled payable).
 * The accrued value of a line is worked out on the running total of the order line, so receipts in parts add up
 * to the order amount exactly.
 */
const postReceipt = async (receipt, po, site, userId, session) => {
  if (po.freightSeparate && receipt.kind === GR_KIND.GOODS && receipt.freightOrdinal === undefined) {
    const prior = await GoodsReceipt.find({
      site,
      purchaseOrder: po._id,
      kind: GR_KIND.GOODS,
      postedAt: { $exists: true },
      _id: { $ne: receipt._id },
    })
      .setOptions({ autopopulate: false })
      .session(session)
      .lean();
    receipt.freightOrdinal = prior.length + 1;
    const reserved = prior.reduce(
      (sum, old) =>
        sum +
        Number(
          old.freightAllowance !== undefined
            ? old.freightAllowance
            : round((po.freightAmount || 0) / (po.shippingStops || 1), 2)
        ),
      0
    );
    const stages = Math.max(0, Number(po.shippingStops || 1) - prior.length);
    receipt.freightAllowance = stages > 0 ? Math.max(0, round(((po.freightAmount || 0) - reserved) / stages, 2)) : 0;
  }
  const accounts = await resolveItemAccounts(
    receipt.items.map((line) => {
      const poItem = po.items.id(line.purchaseOrderItem);
      return { product: line.product, account: poItem.account, tax: null, taxAmount: 0 };
    }),
    site,
    session
  );
  receipt.items.forEach((line, index) => {
    const poItem = po.items.id(line.purchaseOrderItem);
    line.priceRevision = Number(poItem.priceRevision || 0);
    const previousQty = Number(poItem.receivedQty || 0);
    poItem.receivedQty = qty(poItem.receivedQty + line.receivedQty);
    // A 100% DP bill already covers the purchase price. Its zero-value physical line needs no second vendor bill.
    if (isPrepaidPhysicalItem(po, poItem) && !(po.freightSeparate && po.freightAmount > 0)) {
      poItem.billedQty = poItem.receivedQty;
      poItem.clearedQty = poItem.receivedQty;
      // eslint-disable-next-line no-param-reassign
      line.billedQty = line.receivedQty;
    }
    // Revised orders keep historical goods/freight accruals and allocate only the remaining cost.
    if (po.freightSeparate && poItem.freightAccruedAmount !== undefined) {
      const open = Math.max(0, poItem.quantity - previousQty);
      const freight =
        accounts[index].isInventory && open > 0
          ? round(
              (Math.max(0, Number(poItem.freightAmount || 0) - poItem.freightAccruedAmount) * line.receivedQty) / open,
              2
            )
          : 0;
      const goodsAccrued = round(poItem.accruedAmount - poItem.freightAccruedAmount, 2);
      const goods = open > 0 ? round((Math.max(0, poItem.amount - goodsAccrued) * line.receivedQty) / open, 2) : 0;
      line.freightAmount = freight;
      line.accrualAmount = round(goods + freight, 2);
      poItem.freightAccruedAmount = round(poItem.freightAccruedAmount + freight, 2);
    } else {
      const target = proportionalAmount(
        poItem.amount + (po.freightSeparate && !accounts[index].isInventory ? 0 : poItem.freightAmount || 0),
        poItem.quantity,
        poItem.receivedQty
      );
      line.accrualAmount = Math.max(0, round(target - poItem.accruedAmount, 2));
    }
    poItem.accruedAmount = round(poItem.accruedAmount + line.accrualAmount, 2);
  });

  const accrued = receipt.items.some((i) => i.accrualAmount > 0);
  const accrualAccount = accrued ? await common.getMappedAccount(site, 'purchase_unbilled_payable') : null;
  const description = `${GR_KIND_LABEL[receipt.kind]} ${receipt.transactionNumber} (hutang belum ditagih)`;

  // freight policy: `capitalize` keeps the freight in the cost of the stock, `expense` books it on the shipping account
  const policy = ((await settingService.getGeneralSetting(site)) || {}).purchaseFreightPolicy || 'capitalize';
  const split = receipt.items.map((line, index) => {
    const poItem = po.items.id(line.purchaseOrderItem);
    let freightPart = 0;
    if (po.freightSeparate && poItem.freightAccruedAmount !== undefined) freightPart = line.freightAmount;
    else if (poItem.freightAmount > 0 && !(po.freightSeparate && !accounts[index].isInventory))
      freightPart = round((line.accrualAmount * poItem.freightAmount) / (poItem.amount + poItem.freightAmount), 2);
    const expensed = policy === 'expense' && accounts[index].isInventory ? freightPart : 0;
    return { cost: round(line.accrualAmount - expensed, 2), expensed, freightInCost: freightPart - expensed };
  });
  receipt.items.forEach((line, index) => {
    // eslint-disable-next-line no-param-reassign
    line.freightAmount = split[index].expensed + split[index].freightInCost;
  });
  const shippingAccount = split.some((s) => s.expensed > 0)
    ? await common.getMappedAccount(site, 'purchase_shipping')
    : null;

  // faktur DP: this receipt's share of the paid DP moves from Uang Muka Pembelian to the cost of what it received
  const receivable = receivableLines(po);
  const prepaidBasis = prepaidBasisOf(po);
  const advanceShare = advanceToRecognize(
    {
      posted: po.advancePostedAmount || 0,
      recognized: po.advanceRecognizedAmount || 0,
      receivableValue: prepaidBasis
        ? prepaidBasis.total
        : receivable.reduce((sum, i) => sum + i.amount + (i.freightAmount || 0), 0),
      accruedValue: prepaidBasis ? prepaidBasis.received : receivable.reduce((sum, i) => sum + (i.accruedAmount || 0), 0),
      complete: receivable.every((i) => qty(i.receivedQty) >= qty(i.quantity)),
    },
    2
  );
  const weights = split.map(
    (s, index) =>
      s.cost + prepaidValueOf(po, po.items.id(receipt.items[index].purchaseOrderItem), receipt.items[index].receivedQty)
  );
  const shares = allocate(advanceShare, weights.some((w) => w > 0) ? weights : weights.map(() => 1), 2);
  receipt.items.forEach((line, index) => {
    // eslint-disable-next-line no-param-reassign
    line.advanceAmount = shares[index];
  });
  if (advanceShare > 0) {
    // eslint-disable-next-line no-param-reassign
    po.advanceRecognizedAmount = round((po.advanceRecognizedAmount || 0) + advanceShare, 2);
  }
  const advanceAccount = advanceShare > 0 ? await common.getMappedAccount(site, 'purchase_advance_payment') : null;

  let transactionDetail;
  try {
    transactionDetail = buildReceiptJournalLines({
      items: [
        ...receipt.items.map((item, index) => ({
          account: accounts[index].expenseAccount,
          amount: round(split[index].cost + shares[index], 2),
        })),
        ...split.map((s) => ({ account: shippingAccount, amount: s.expensed })),
      ],
      accrualAccount,
      advance: advanceShare > 0 ? { account: advanceAccount, amount: advanceShare } : null,
      description: advanceShare > 0 ? `${description} + uang muka` : description,
    });
  } catch (error) {
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, error.message);
  }
  if (transactionDetail.length > 0) {
    await common.assertPeriodOpen(receipt.transactionDate, site);
    const journal = await journalService.createJournalTransaction(
      {
        site,
        transactionDate: receipt.transactionDate,
        notes: description,
        transactionDetail,
        sourceType: JOURNAL_SOURCE.RECEIPT,
        sourceId: receipt._id,
      },
      session,
      userId
    );
    // eslint-disable-next-line no-param-reassign
    receipt.journalTransaction = journal._id;
  }

  // stocked products also bring their quantity and the same value into a warehouse, so the stock value equals what is
  // debited to the inventory account (a service acceptance has none)
  if (accounts.some((account) => account.isInventory)) {
    const warehouse = await warehouseService.resolveWarehouse(site, idOf(receipt.warehouse), session);
    // eslint-disable-next-line no-param-reassign
    receipt.warehouse = warehouse._id;
    // one line after the other: each reads the balance the one before wrote
    await receipt.items.reduce(
      (previous, line, index) =>
        previous.then(() =>
          accounts[index].isInventory
            ? stockService.receive({
                site,
                product: idOf(line.product),
                warehouse: warehouse._id,
                quantity: line.receivedQty,
                // the DP share is part of the cost of the stock, as it is of the inventory account
                value: round(split[index].cost + shares[index], 2),
                costBreakdown: {
                  dpp: round(split[index].cost - split[index].freightInCost + shares[index], 2),
                  freight: split[index].freightInCost,
                  vat: 0,
                },
                date: receipt.transactionDate,
                source: { type: STOCK_SOURCE.RECEIPT, id: receipt._id, itemId: line._id },
                journalTransaction: receipt.journalTransaction || undefined,
                userId,
                session,
              })
            : null
        ),
      Promise.resolve()
    );
  }
  // eslint-disable-next-line no-param-reassign
  receipt.status = GR_STATUS.POSTED;
  // eslint-disable-next-line no-param-reassign
  receipt.postedAt = new Date();
};

/** Hold (or release, with `sign` -1) the quantities of a BAPP that waits for approval. */
const holdPending = (po, receipt, sign) => {
  receipt.items.forEach((line) => {
    const poItem = po.items.id(line.purchaseOrderItem);
    poItem.pendingQty = Math.max(0, qty((poItem.pendingQty || 0) + sign * line.receivedQty));
  });
};

/**
 * Record a goods receipt (FPB) or submit a service acceptance (BAPP) for a sent order that is received. A FPB is
 * posted at once with its accrual journal; a BAPP waits for approval with its quantities held on the order.
 * `files` are the uploaded attachments (multipart field `attachments`): the signed BAPP is required for a BAPP.
 * An order with a down payment is received only after its DP is paid.
 */
const createGoodsReceipt = async (data, site, userId, files = []) => {
  const precision = await common.getPrecision(site);
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const po = await getOrder(data.purchaseOrder, site, session);
    // a PO waiting for its DP passes here: `assertAdvancePaid` below says what is still to do for the DP
    common.assertStatus(
      po,
      [...PO_RECEIVABLE_STATUSES, PO_STATUS.WAITING_ADVANCE],
      'Penerimaan hanya bisa untuk PO/SPK yang masih berjalan (belum ditutup atau dibatalkan)'
    );
    if (po.withReceipt === false) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'PO/SPK ini tidak memakai FPB/BAPP: catat fakturnya langsung dari PO/SPK');
    }
    const goodsBlockReason = goodsReceiptBlockReason(po);
    if (goodsBlockReason) throw new ApiError(httpStatus.BAD_REQUEST, goodsBlockReason);
    // an order with a down payment is received only after the DP is paid (faktur DP or DP payment request)
    await orderService.assertAdvancePaid(po, site, session);
    const selected = data.items.map((line) => po.items.id(line.purchaseOrderItem)).filter(Boolean);
    const kinds = new Set(selected.map((item) => item.kind || (po.isService ? 'SERVICE' : 'GOODS')));
    if (kinds.size > 1) throw new ApiError(httpStatus.BAD_REQUEST, 'Pisahkan FPB barang dan BAPP jasa');
    const kind = kinds.has('SERVICE') ? GR_KIND.SERVICE : GR_KIND.GOODS;
    common.assertComplete(
      required.receiptErrors({ isService: kind === GR_KIND.SERVICE, ...data, fileCount: files.length }),
      `Lengkapi ${kind === GR_KIND.SERVICE ? 'BAPP' : 'FPB'} terlebih dahulu`
    );
    if (data.warehouse && !(await Warehouse.exists({ _id: data.warehouse, site }))) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Gudang tidak ditemukan');
    }
    const items = buildLines(po, data.items);
    const transactionNumber = await generatePurchaseNumber(
      site,
      kind === GR_KIND.SERVICE ? 'serviceAcceptance' : 'goodsReceipt',
      { session }
    );
    const receipt = new GoodsReceipt({
      site,
      transactionNumber,
      transactionDate: data.transactionDate,
      kind,
      purchaseOrder: po._id,
      vendor: idOf(po.vendor),
      deliveryNote: data.deliveryNote,
      warehouse: data.warehouse || idOf(po.warehouse) || null,
      memo: data.memo,
      items,
      amount: valueOf(po, items, precision),
      createdBy: userId,
      updatedBy: userId,
    });
    // stored last, once the receipt is valid (the media records are outside the transaction)
    if (files.length) receipt.attachments = (await MediasModule.service.uploadFiles(files, site)).map((m) => m._id);

    if (kind === GR_KIND.SERVICE) {
      engine.submitForApproval(receipt, await approvalService.getPlanFor(site, APPROVAL_KEY, receipt.amount));
      receipt.status = GR_STATUS.PENDING_APPROVAL;
      holdPending(po, receipt, 1);
    } else {
      await postReceipt(receipt, po, site, userId, session);
    }
    po.updatedBy = userId;
    await po.save({ session });
    await receipt.save({ session });
    await orderService.refreshOrderStatus([po._id], site, session);
    await activity.record(
      {
        site,
        documentType: ACTIVITY_DOC_TYPE.GOODS_RECEIPT,
        document: receipt,
        action: kind === GR_KIND.SERVICE ? ACTIVITY_ACTION.SUBMIT : ACTIVITY_ACTION.CREATE,
        actor: userId,
        totalLevels: (receipt.approvalPlan || []).length || null,
      },
      { session }
    );

    await session.commitTransaction();
    logger.info(`${GR_KIND_LABEL[kind]} dicatat`, {
      id: receipt.id,
      transactionNumber,
      purchaseOrder: po.id,
      status: receipt.status,
      journal: receipt.journalTransaction ? String(receipt.journalTransaction) : null,
    });
    return receipt;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** Approve the waiting level of a BAPP; after the last level it is received on the order and journaled. */
const approveGoodsReceipt = async (receiptId, site, actor, note) => {
  const segregation = await common.getSegregationOfDuties(site);
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const receipt = await getGoodsReceiptById(receiptId, site, { session });
    common.assertStatus(receipt, [GR_STATUS.PENDING_APPROVAL], 'BAPP tidak sedang menunggu persetujuan');
    common.assertComplete(required.serviceAcceptanceApprovalErrors(receipt), 'BAPP belum bisa disetujui');
    const isLast = engine.recordApproval(receipt, actor, note, { segregation });
    if (isLast) {
      const po = await getOrder(receipt.purchaseOrder, site, session);
      holdPending(po, receipt, -1);
      await postReceipt(receipt, po, site, actor.id, session);
      po.updatedBy = actor.id;
      await po.save({ session });
    }
    receipt.updatedBy = actor.id;
    await receipt.save({ session });
    if (isLast) await orderService.refreshOrderStatus([receipt.purchaseOrder], site, session);
    await activity.recordApproval(
      {
        site,
        documentType: ACTIVITY_DOC_TYPE.GOODS_RECEIPT,
        document: receipt,
        action: ACTIVITY_ACTION.APPROVE,
        actor,
        note,
      },
      { session }
    );
    await session.commitTransaction();
    logger.info('BAPP disetujui', { id: receipt.id, by: actor.id, final: isLast });
    return receipt;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** Reject a BAPP: its held quantities are released and it goes back to the PIC. */
const rejectGoodsReceipt = async (receiptId, site, actor, reason) => {
  const segregation = await common.getSegregationOfDuties(site);
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const receipt = await getGoodsReceiptById(receiptId, site, { session });
    common.assertStatus(receipt, [GR_STATUS.PENDING_APPROVAL], 'BAPP tidak sedang menunggu persetujuan');
    const rejectionMeta = activity.rejectionMeta(receipt, actor);
    engine.recordRejection(receipt, actor, reason, { segregation });
    const po = await getOrder(receipt.purchaseOrder, site, session);
    holdPending(po, receipt, -1);
    await po.save({ session });
    receipt.status = GR_STATUS.REJECTED;
    receipt.updatedBy = actor.id;
    await receipt.save({ session });
    await activity.record(
      {
        site,
        documentType: ACTIVITY_DOC_TYPE.GOODS_RECEIPT,
        document: receipt,
        action: ACTIVITY_ACTION.REJECT,
        actor,
        note: reason,
        ...rejectionMeta,
      },
      { session }
    );
    await session.commitTransaction();
    logger.info('BAPP ditolak', { id: receipt.id, by: actor.id });
    return receipt;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** The PIC fixes a rejected BAPP (date, lines, notes) and submits it again. */
const resubmitGoodsReceipt = async (receiptId, data, site, userId) => {
  const precision = await common.getPrecision(site);
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const receipt = await getGoodsReceiptById(receiptId, site, { session });
    common.assertStatus(receipt, [GR_STATUS.REJECTED], 'Hanya BAPP yang ditolak yang bisa diajukan ulang');
    const po = await getOrder(receipt.purchaseOrder, site, session);
    common.assertStatus(po, [...PO_RECEIVABLE_STATUSES, PO_STATUS.WAITING_ADVANCE], 'PO/SPK sudah ditutup atau dibatalkan');
    if (
      data.items &&
      data.items.some((line) => {
        const item = po.items.id(line.purchaseOrderItem);
        return item && item.kind === 'GOODS';
      })
    )
      throw new ApiError(httpStatus.BAD_REQUEST, 'BAPP hanya dapat memuat jasa; barang harus melalui FPB');
    if (data.items) receipt.items = buildLines(po, data.items);
    ['transactionDate', 'deliveryNote', 'warehouse', 'memo'].forEach((field) => {
      if (data[field] !== undefined) receipt[field] = data[field];
    });
    if (!data.items) buildLines(po, receipt.items);
    const { deliveryNote, transactionDate } = receipt;
    const fileCount = (receipt.attachments || []).length;
    common.assertComplete(
      required.receiptErrors({ isService: true, deliveryNote, transactionDate, fileCount }),
      'Lengkapi BAPP terlebih dahulu'
    );
    receipt.amount = valueOf(po, receipt.items, precision);
    engine.submitForApproval(receipt, await approvalService.getPlanFor(site, APPROVAL_KEY, receipt.amount));
    receipt.status = GR_STATUS.PENDING_APPROVAL;
    holdPending(po, receipt, 1);
    await po.save({ session });
    receipt.updatedBy = userId;
    await receipt.save({ session });
    await activity.record(
      {
        site,
        documentType: ACTIVITY_DOC_TYPE.GOODS_RECEIPT,
        document: receipt,
        action: ACTIVITY_ACTION.SUBMIT,
        actor: userId,
        totalLevels: (receipt.approvalPlan || []).length || null,
      },
      { session }
    );
    await session.commitTransaction();
    logger.info('BAPP diajukan ulang', { id: receipt.id, by: userId });
    return receipt;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const hasBillableQuantity = {
  $anyElementTrue: [
    {
      $map: {
        input: { $ifNull: ['$items', []] },
        as: 'item',
        in: { $gt: [roundQty({ $subtract: ['$$item.receivedQty', { $ifNull: ['$$item.billedQty', 0] }] }), 0] },
      },
    },
  ],
};

/** List receipts. A billable receipt still has quantity available after draft reservations. */
const getGoodsReceipts = async (site, query = {}, options = {}) => {
  const siteId = new mongoose.Types.ObjectId(site);
  const filter = { site: siteId, deleted: false };
  const statuses = [].concat(query.status || []).flatMap((raw) => {
    const status = GR_STATUS_FILTER_ALIASES[raw] || raw;
    return status === GR_STATUS.POSTED ? [GR_DISPLAY_STATUS.BILLED, GR_DISPLAY_STATUS.UNBILLED] : status;
  });
  if (query.kind) filter.kind = query.kind;
  if (query.purchaseOrder) filter.purchaseOrder = new mongoose.Types.ObjectId(query.purchaseOrder);
  if (query.vendor) filter.vendor = new mongoose.Types.ObjectId(query.vendor);
  if (query.startDate || query.endDate) {
    filter.transactionDate = {};
    if (query.startDate) filter.transactionDate.$gte = new Date(query.startDate);
    if (query.endDate) filter.transactionDate.$lte = new Date(query.endDate);
  }

  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 10;
  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const sortDirection = query.sortOrder === 'asc' ? 1 : -1;
  const displayStages = receiptDisplayStatusStages(siteId, {
    ...(query.search ? { transactionNumber: 1 } : {}),
    ...(query.billable ? { billable: { $and: [{ $eq: ['$status', GR_STATUS.POSTED] }, hasBillableQuantity] } } : {}),
  });
  const metrics = {
    pendingApproval: countStatus(GR_DISPLAY_STATUS.PENDING_APPROVAL, '$displayStatus'),
    unbilled: countStatus(GR_DISPLAY_STATUS.UNBILLED, '$displayStatus'),
    billed: countStatus(GR_DISPLAY_STATUS.BILLED, '$displayStatus'),
  };
  const match = {};
  if (statuses.length) match.displayStatus = { $in: statuses };
  if (query.billable) match.billable = true;
  if (query.search) Object.assign(match, common.numberSearch(query.search));
  const listFilter = { $match: match };
  const [result] = await GoodsReceipt.aggregate([
    { $match: filter },
    { $sort: { [sortField]: sortDirection, _id: sortDirection } },
    ...displayStages,
    {
      $facet: {
        rows: [listFilter, ...(options.all ? [] : [{ $skip: (page - 1) * limit }, { $limit: limit }])],
        totals: [listFilter, { $count: 'count' }],
        summary: listSummaryStages(metrics),
      },
    },
  ]);

  const { rows, totals, summary } = result;
  const totalResults = totals[0]?.count || 0;
  const docs = rows.length ? await GoodsReceipt.find({ site: siteId, _id: { $in: rows.map((row) => row._id) } }) : [];
  const docsById = new Map(docs.map((doc) => [String(doc._id), doc]));
  const links = await linksOf(docs, site);
  const results = rows.flatMap(({ _id, displayStatus, coveredByAdvance }) => {
    const doc = docsById.get(String(_id));
    if (!doc) return [];
    return [
      {
        ...doc.toJSON(),
        ...receiptStatusFields(displayStatus, coveredByAdvance),
        documentLabel: GR_KIND_LABEL[doc.kind],
        ...links.get(String(doc._id)),
      },
    ];
  });
  return {
    results,
    page,
    limit,
    totalPages: Math.ceil(totalResults / limit),
    totalResults,
    summary: summary[0] || emptyListSummary(metrics),
  };
};

/**
 * Void a receipt. A posted one gives back its quantities and accrual to the order and its journal is reversed
 * (not once it is billed); a waiting or rejected BAPP only releases what it held.
 */
const voidGoodsReceipt = async (receiptId, reason, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const receipt = await getGoodsReceiptById(receiptId, site, { session });
    common.assertStatus(
      receipt,
      [GR_STATUS.POSTED, GR_STATUS.PENDING_APPROVAL, GR_STATUS.REJECTED],
      'Penerimaan sudah dibatalkan'
    );
    const po = await getOrder(receipt.purchaseOrder, site, session);
    if (po.status === PO_STATUS.VOID) throw new ApiError(httpStatus.BAD_REQUEST, 'PO/SPK sudah dibatalkan');

    if (receipt.status === GR_STATUS.PENDING_APPROVAL) holdPending(po, receipt, -1);
    if (receipt.status === GR_STATUS.POSTED) {
      const activeBill = await PurchaseBill.exists({
        site,
        deleted: false,
        status: { $ne: BILL_STATUS.VOID },
        $or: [{ goodsReceipts: receipt._id }, { 'items.goodsReceipt': receipt._id }],
      }).session(session);
      const advanceCovered = (line) => {
        const poItem = po.items.id(line.purchaseOrderItem);
        return isPrepaidPhysicalItem(po, poItem) && qty(line.billedQty) === qty(line.receivedQty);
      };
      if (activeBill || receipt.items.some((line) => line.billedQty > 0 && !advanceCovered(line))) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Penerimaan sudah difaktur. Batalkan fakturnya terlebih dahulu');
      }
      receipt.items.forEach((line) => {
        const poItem = po.items.id(line.purchaseOrderItem);
        if (po.freightSeparate && Number(line.priceRevision || 0) !== Number(poItem.priceRevision || 0))
          throw new ApiError(
            httpStatus.CONFLICT,
            'FPB memakai revisi harga lama; pembatalan memerlukan koreksi jurnal perubahan harga terkait'
          );
        const remaining = qty(poItem.receivedQty - line.receivedQty);
        const accrued = round(poItem.accruedAmount - line.accrualAmount, 2);
        const coveredQty = advanceCovered(line) ? qty(line.billedQty) : 0;
        if (remaining < qty(poItem.billedQty - coveredQty) || accrued < poItem.accrualClearedAmount) {
          throw new ApiError(httpStatus.BAD_REQUEST, 'Barang/jasa sudah difaktur. Batalkan fakturnya terlebih dahulu');
        }
        poItem.receivedQty = remaining;
        if (poItem.freightAccruedAmount !== undefined)
          poItem.freightAccruedAmount = Math.max(0, round(poItem.freightAccruedAmount - Number(line.freightAmount || 0), 2));
        if (coveredQty > 0) {
          poItem.billedQty = qty(poItem.billedQty - coveredQty);
          poItem.clearedQty = qty(poItem.clearedQty - coveredQty);
        }
        poItem.accruedAmount = Math.max(0, accrued);
      });
      // the DP share goes back to Uang Muka Pembelian with the reversed journal
      const advanceBack = round(
        receipt.items.reduce((sum, line) => sum + (line.advanceAmount || 0), 0),
        2
      );
      if (advanceBack > 0)
        po.advanceRecognizedAmount = Math.max(0, round((po.advanceRecognizedAmount || 0) - advanceBack, 2));
      // the stock that came in is taken out again; refused when it was used meanwhile
      const grSource = { type: STOCK_SOURCE.RECEIPT, id: receipt._id };
      await stockService.reverse({ site, source: grSource, userId, session });
      if (receipt.journalTransaction) {
        await common.assertPeriodOpen(receipt.transactionDate, site);
        const voided = await journalService.voidJournalTransaction(receipt.journalTransaction, userId, {
          session,
          bypassSourceBlock: true,
        });
        await stockService.pointReversalsToJournal({
          site,
          source: grSource,
          from: receipt.journalTransaction,
          to: voided && voided.reversedBy,
          session,
        });
      }
    }
    po.updatedBy = userId;
    await po.save({ session });

    receipt.status = GR_STATUS.VOID;
    receipt.approvalStage = null;
    receipt.voidReason = reason;
    receipt.updatedBy = userId;
    await receipt.save({ session });
    await orderService.refreshOrderStatus([po._id], site, session);
    await activity.record(
      {
        site,
        documentType: ACTIVITY_DOC_TYPE.GOODS_RECEIPT,
        document: receipt,
        action: ACTIVITY_ACTION.VOID,
        actor: userId,
        note: reason,
      },
      { session }
    );

    await session.commitTransaction();
    logger.info('Penerimaan dibatalkan', { id: receipt.id, by: userId });
    return receipt;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** Add uploaded files to a receipt that is not void. */
const addGoodsReceiptAttachments = async (receiptId, files, site) => {
  const doc = await getGoodsReceiptById(receiptId, site);
  if (doc.status === GR_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Lampiran tidak bisa ditambahkan pada penerimaan yang dibatalkan');
  }
  return common.addAttachments(doc, files, site);
};

module.exports = {
  toView,
  getGoodsReceiptById,
  createGoodsReceipt,
  approveGoodsReceipt,
  rejectGoodsReceipt,
  resubmitGoodsReceipt,
  getGoodsReceipts,
  voidGoodsReceipt,
  addGoodsReceiptAttachments,
};
