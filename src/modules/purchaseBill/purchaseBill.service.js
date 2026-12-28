const crypto = require('crypto');
/* eslint-disable no-param-reassign, no-restricted-syntax, no-await-in-loop */
const httpStatus = require('http-status');
const mongoose = require('mongoose');
const moment = require('moment-timezone');
const { periodFilter, resolvePeriod } = require('../purchase/purchase.period');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { reconcileBillTaxes } = require('./purchaseBill.taxResidual');
const { receiptInvoiceFreight, freightShares } = require('../purchase/purchase.freight');
const { Product } = require('../product/product.model');
const { round } = require('../../utils/math');
const { roundMoney } = require('../../utils/money');
const retryOnVersionConflict = require('../../utils/retryOnVersionConflict');
const { PurchaseBill } = require('./purchaseBill.model');
const { PAYMENT_REQUEST_AMOUNT_HOLD_STATUSES } = require('../purchasePayment/paymentRequest.constant');
const { paymentRequestRefsByBill } = require('./purchaseBill.paymentRequestRefs');
const {
  BILL_STATUS,
  BILL_STATUS_LABEL,
  BILL_KIND,
  BILL_TYPE,
  BILL_SOURCE,
  BILL_EDITABLE_STATUSES,
  BILL_PAYABLE_STATUSES,
  BILL_DISPLAY_STATUS,
  BILL_DISPLAY_STATUS_LABEL,
  PRICE_TOLERANCE_PERCENT,
  VARIANCE_TYPE,
} = require('./purchaseBill.constant');
const {
  buildBillJournalLines,
  hasInventoryPriceVariance,
  inventoryPriceVarianceOf,
  buildInventoryVarianceReclassificationLines,
} = require('./purchaseBill.journal');
const { findTotalVariance, displayStatusOf } = require('./purchaseBill.calc');
const { jakartaDay } = require('./purchaseBill.aging');
const { checkBillLines, sourceTermOf } = require('./purchaseBill.sources');
const { attachmentKindError, addKindedAttachments, withAttachmentKinds } = require('./purchaseBill.attachments');
const { verificationErrors } = require('./purchaseBill.verification');
const { invoiceIdentityChanged } = require('./purchaseBill.invoiceIdentity');
const { assertUniqueVendorInvoice } = require('./purchaseBill.invoiceUniqueness');
const { billDateErrors } = require('../purchase/purchase.required');
const MediasModule = require('../medias');
const credit = require('./purchaseBill.credit');
const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { PO_BILLABLE_STATUSES, PO_STATUS } = require('../purchaseOrder/purchaseOrder.constant');
const { isBillOnly } = require('../purchaseOrder/purchaseOrder.status');
const orderService = require('../purchaseOrder/purchaseOrder.service');
const { GoodsReceipt } = require('../goodsReceipt/goodsReceipt.model');
const { GR_STATUS } = require('../goodsReceipt/goodsReceipt.constant');
const { Contact } = require('../contact/contact.model');
const paymentTermService = require('../paymentTerm/paymentTerm.service');
const { PaymentTerm } = require('../paymentTerm/paymentTerm.model');
const { snapshotOf, termKey, dueDateFor, SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const { AMOUNT_TYPE, allocate, proportionalAmount } = require('../purchase/purchase.calc');
const { JOURNAL_SOURCE } = require('../purchase/purchase.constant');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const { resolveItemAccounts } = require('../purchase/purchaseAccounts');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const journalService = require('../journal/journal.service');
const { JournalTransaction } = require('../journal/journal.model');
const { JournalTransactionDetail } = require('../journal/journalDetail.model');
const { assertDifferentUser } = require('../approval/approval.engine');
const common = require('../purchase/purchase.common');
const { queryList } = require('../purchase/purchase.listQuery');
const { countWhen, summarizePurchaseList } = require('../purchase/purchase.listSummary');
const { getDecimalPrecision } = require('../setting/setting.service');
const { refsOf, pick } = require('../purchase/purchase.refs');
const { journalsOf } = require('../purchase/purchase.journals');
const { Tax } = require('../tax/tax.model');
const { Tag } = require('../tag/tag.model');
const { PurchaseOrderPriceChange } = require('../purchaseOrder/purchaseOrderPriceChange.model');
const { postPriceAdjustmentEntries } = require('../purchaseOrder/purchaseOrder.priceChange');
const { advanceOnlyPriceChangeEligible } = require('../purchaseOrder/purchaseOrder.priceChangeEligibility');
const { cbdBillDisplayOf } = require('../purchaseOrder/purchaseOrder.cbdPresentation');
const { accrualToClear } = require('./purchaseBill.accrual');
const { goodsValueOf } = require('../goodsReceipt/goodsReceipt.cost');
const { planAdvanceApplications } = require('./purchaseBill.advanceApplication');
const { paymentStagesForLines } = require('../purchase/paymentStage');

const SORTABLE = ['transactionDate', 'dueDate', 'createdAt', 'transactionNumber', 'finalAmount'];
const QTY_PRECISION = 4;
const qty = (value) => round(value || 0, QTY_PRECISION);

const idOf = (value) => (value && value._id ? value._id : value) || null;
const key = (value) => String(idOf(value));

const assertTagsBelongToSite = async (tags, site, session) => {
  if (!tags || !tags.length) return;
  const ids = tags.map((tag) => String(tag).toLowerCase());
  if (new Set(ids).size !== ids.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Tag faktur tidak boleh duplikat');
  const count = await Tag.countDocuments({ _id: { $in: ids }, site }).session(session || null);
  if (count !== ids.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Tag faktur tidak ditemukan pada site ini');
};

const pendingPriceChangeOf = async (orderIds, site, session) => {
  const ids = [...new Set((orderIds || []).filter(Boolean).map(String))];
  if (ids.length === 0) return null;
  return PurchaseOrderPriceChange.findOne({
    site,
    purchaseOrder: { $in: ids },
    status: 'PENDING_APPROVAL',
  })
    .session(session || null)
    .lean();
};

const assertNoPendingPriceChange = async (orderIds, site, session) => {
  const pending = await pendingPriceChangeOf(orderIds, site, session);
  if (pending)
    throw new ApiError(
      httpStatus.CONFLICT,
      'Faktur belum bisa dicatat sampai perubahan harga PO/SPK disetujui atau ditolak'
    );
};

const getPurchaseBillById = async (billId, site, { session } = {}) => {
  const doc = await PurchaseBill.findOne({ _id: billId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Faktur vendor tidak ditemukan');
  return doc;
};

const baseView = (doc, now) => {
  const display = displayStatusOf(doc, now);
  const { attachmentKinds, ...json } = doc.toJSON ? doc.toJSON() : doc;
  return {
    ...json,
    attachments: withAttachmentKinds(json.attachments, attachmentKinds),
    statusLabel: BILL_STATUS_LABEL[doc.status],
    displayStatus: display,
    displayStatusLabel: BILL_DISPLAY_STATUS_LABEL[display],
    // a bill without order is not matched against anything
    noMatch: doc.source === BILL_SOURCE.MANUAL,
  };
};

/** Load payment requests for several bills in one batch, keeping rejection history after cancellation. */
const paymentRequestsOfBills = async (bills, site) => {
  if (!bills.length) return [];
  // eslint-disable-next-line global-require
  const { PurchasePaymentRequest } = require('../purchasePayment/paymentRequest.model');
  return PurchasePaymentRequest.find({
    site,
    'items.bill': { $in: bills.map((bill) => bill._id) },
    $or: [{ status: { $ne: 'CANCELLED' } }, { rejectedAt: { $ne: null } }],
  })
    .setOptions({ autopopulate: false })
    .select('transactionNumber status items paymentVoucher rejectedAt rejectedBy rejectionReason')
    .populate({ path: 'rejectedBy', select: 'name', options: { autopopulate: false } })
    .lean();
};

/** Payment request references of several bills, queried and grouped in one batch. */
const paymentRequestRefsOf = async (bills, site) => {
  if (!bills.length) return new Map();
  return paymentRequestRefsByBill(bills, await paymentRequestsOfBills(bills, site));
};

/**
 * Links of several bills, by bill id: numbers of their orders, receipts, payment requests and returns, and how much
 * of what each still owes is already held by open payment requests (`heldAmount`) or can still be requested
 * (`requestableAmount`).
 */
const linksOf = async (bills, site) => {
  const ids = bills.map((b) => b._id);
  const scheduleOrderIds = [
    ...new Set(
      bills.flatMap((bill) =>
        (bill.items || [])
          .map((item) => item.purchaseOrder)
          .filter(Boolean)
          .map(String)
      )
    ),
  ];
  const [orders, receipts, requests, returns, scheduleOrders] = await Promise.all([
    refsOf(
      'PurchaseOrder',
      bills.flatMap((b) => b.purchaseOrders || []),
      site
    ),
    refsOf(
      'GoodsReceipt',
      bills.flatMap((b) => b.goodsReceipts || []),
      site
    ),
    paymentRequestsOfBills(bills, site),
    mongoose.models.PurchaseReturn
      ? mongoose.models.PurchaseReturn.find({ site, bill: { $in: ids }, status: { $ne: 'VOID' } })
          .setOptions({ autopopulate: false })
          .select('transactionNumber status settlement finalAmount bill')
          .lean()
      : [],
    PurchaseOrder.find({ _id: { $in: scheduleOrderIds }, site })
      .setOptions({ autopopulate: false })
      .select('transactionNumber termSnapshot.periodUnit items._id items.schedule')
      .lean(),
  ]);
  const paymentRequestRefs = paymentRequestRefsByBill(bills, requests);
  const scheduleOrdersById = new Map(scheduleOrders.map((order) => [String(order._id), order]));
  return new Map(
    bills.map((bill) => {
      const billKey = String(bill._id);
      const own = requests.filter((r) => r.items.some((i) => String(i.bill) === billKey));
      const held = own
        .filter((r) => PAYMENT_REQUEST_AMOUNT_HOLD_STATUSES.includes(r.status))
        .reduce((sum, r) => sum + r.items.filter((i) => String(i.bill) === billKey).reduce((t, i) => t + i.amount, 0), 0);
      return [
        billKey,
        {
          purchaseOrderRefs: (bill.purchaseOrders || []).map((id) => pick(orders, id)).filter(Boolean),
          goodsReceiptRefs: (bill.goodsReceipts || []).map((id) => pick(receipts, id)).filter(Boolean),
          paymentStages: paymentStagesForLines(bill.items, scheduleOrdersById),
          paymentRequestRefs: paymentRequestRefs.get(billKey) || [],
          returnRefs: returns
            .filter((r) => String(r.bill) === billKey)
            .map(({ _id, bill: ignored, ...rest }) => ({ id: String(_id), ...rest })),
          heldAmount: round(held, 2),
          requestableAmount: BILL_PAYABLE_STATUSES.includes(bill.status)
            ? Math.max(round((bill.remainingAmount || 0) - held, 2), 0)
            : 0,
        },
      ];
    })
  );
};

/**
 * The journals of a bill: its verification journal and the journals of the down payments it used, each voided one
 * with its reversal.
 */
const billJournalsOf = (doc, site) =>
  journalsOf(
    [
      { id: doc.journalTransaction, role: 'BILL', label: 'Verifikasi faktur' },
      {
        id: doc.inventoryVarianceReclassificationJournal,
        role: 'INVENTORY_VARIANCE_RECLASSIFICATION',
        label: 'Reklasifikasi selisih harga persediaan',
      },
      ...(doc.creditApplications || [])
        .filter((a) => a.journalTransaction)
        .map((a) => ({ id: a.journalTransaction, role: 'ADVANCE', label: 'Potongan uang muka' })),
    ],
    site
  );

/** One bill as the screens need it (see `linksOf`), with its journals. */
const toView = async (doc, site) => ({
  ...baseView(doc),
  ...(await linksOf([doc], site)).get(String(doc._id)),
  journals: await billJournalsOf(doc, site),
});

/** Orders and receipts a bill (or its request) refers to, loaded once and kept by id. */
const loadDocuments = async (lines, site, session) => {
  const receiptIds = [
    ...new Set(
      lines
        .map((l) => l.goodsReceipt)
        .filter(Boolean)
        .map(String)
    ),
  ];
  const receipts = receiptIds.length
    ? await GoodsReceipt.find({ _id: { $in: receiptIds }, site }).session(session || null)
    : [];
  if (receipts.length !== receiptIds.length) throw new ApiError(httpStatus.NOT_FOUND, 'Penerimaan tidak ditemukan');
  const orderIds = [
    ...new Set([...lines.map((l) => l.purchaseOrder), ...receipts.map((r) => r.purchaseOrder)].filter(Boolean).map(String)),
  ];
  const orders = orderIds.length ? await PurchaseOrder.find({ _id: { $in: orderIds }, site }).session(session || null) : [];
  if (orders.length !== orderIds.length) throw new ApiError(httpStatus.NOT_FOUND, 'PO/SPK tidak ditemukan');
  return {
    receipts: new Map(receipts.map((r) => [String(r._id), r])),
    orders: new Map(orders.map((o) => [String(o._id), o])),
  };
};

/**
 * Lines of a bill from the request body, with what is checked by `checkBillLines`.
 * A request line is `{ goodsReceipt, goodsReceiptItem }` (a FPB/BAPP line), `{ purchaseOrder, purchaseOrderItem }`
 * (an order line) or a typed line `{ product | account, description, ... }`; quantity, price and tax default to
 * what is open on the receipt or order line. `goodsReceipts` / `purchaseOrders` bill everything still open.
 */
const expandRequest = (data, docs) => {
  const lines = [...(data.items || [])];
  (data.goodsReceipts || []).forEach((id) => {
    const receipt = docs.receipts.get(String(id));
    receipt.items
      .filter((i) => qty(i.receivedQty - i.billedQty) > 0)
      .forEach((i) => lines.push({ goodsReceipt: receipt._id, goodsReceiptItem: i._id }));
  });
  (data.purchaseOrders || []).forEach((id) => {
    const order = docs.orders.get(String(id));
    order.items
      .filter((i) => (order.withReceipt === false || isBillOnly(i)) && qty(i.quantity - i.billedQty) > 0)
      .forEach((i) => lines.push({ purchaseOrder: order._id, purchaseOrderItem: i._id }));
  });
  return lines;
};

/** Whether a bill line is a down payment line of its order (faktur DP). */
const isAdvanceLine = (line, docs) => {
  if (!line.purchaseOrderItem || line.goodsReceipt) return false;
  const order = docs.orders.get(key(line.purchaseOrder));
  const poItem = order && order.items.id(line.purchaseOrderItem);
  return !!(poItem && poItem.schedule && poItem.schedule.kind === SCHEDULE_KIND.ADVANCE);
};

/**
 * Add (`sign` 1, verify) or take back (-1, void) what DP lines put on Uang Muka Pembelian, on their orders. Taking it
 * back is refused once receipts moved more of the order's DP to the cost than would be left.
 * @throws {ApiError} 400
 */
const addAdvancePosted = (lines, docs, sign) => {
  const byOrder = new Map();
  lines.forEach((line) => {
    if (!(line.advanceCost > 0)) return;
    const orderKey = key(line.purchaseOrder);
    byOrder.set(orderKey, round((byOrder.get(orderKey) || 0) + line.advanceCost, 2));
  });
  byOrder.forEach((amount, orderKey) => {
    const order = docs.orders.get(orderKey);
    if (!order) return;
    const posted = round((order.advancePostedAmount || 0) + sign * amount, 2);
    if (posted < round(order.advanceRecognizedAmount || 0, 2)) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Uang muka faktur ini sudah dibebankan lewat FPB/BAPP ${order.transactionNumber}. Batalkan FPB/BAPP itu terlebih dahulu`
      );
    }
    order.advancePostedAmount = Math.max(0, posted);
  });
};

/** What a bill line of `quantity` holds back of the retention of its termin line. */
const retentionOfLine = (poItem, quantity) => {
  const held = poItem && poItem.schedule && poItem.schedule.retentionAmount;
  if (!(held > 0) || !(poItem.quantity > 0)) return 0;
  return proportionalAmount(held, poItem.quantity, quantity);
};

/**
 * Add (`sign` 1, verify) or take back (-1, void) what a termin bill holds back as retention on its orders, with the PPh it
 * withheld and the base of it (the release is withheld at the same rate). Taking it back is refused once a release
 * paid out more than would be left.
 * @throws {ApiError} 400
 */
const addRetentionHeld = (bill, docs, sign, precision = 2) => {
  const perOrder = new Map();
  bill.items.forEach((line) => {
    if (!line.purchaseOrder) return;
    const orderKey = key(line.purchaseOrder);
    const entry = perOrder.get(orderKey) || { held: 0, base: 0 };
    entry.held = round(entry.held + (line.retentionAmount || 0), precision);
    entry.base = round(
      entry.base + (line.amount || 0) - (line.discountAmount || 0) - (line.retentionAmount || 0),
      precision
    );
    perOrder.set(orderKey, entry);
  });
  const orderKeys = [...perOrder.keys()];
  const withholdingShares = allocate(
    bill.withholdingAmount || 0,
    orderKeys.map((k) => perOrder.get(k).base),
    precision
  );
  orderKeys.forEach((orderKey, index) => {
    const order = docs.orders.get(orderKey);
    if (!order || !order.retention || !(order.retention.totalAmount > 0)) return;
    const { held, base } = perOrder.get(orderKey);
    const heldAmount = round(order.retention.heldAmount + sign * held, precision);
    if (sign < 0 && heldAmount < round(order.retention.releasedAmount || 0, precision)) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Retensi faktur ini sudah dilepas lewat pelepasan retensi ${order.transactionNumber}. Batalkan pelepasan itu terlebih dahulu`
      );
    }
    order.retention.heldAmount = Math.max(0, heldAmount);
    order.retention.withheldWithholding = Math.max(
      0,
      round((order.retention.withheldWithholding || 0) + sign * withholdingShares[index], precision)
    );
    order.retention.withholdingBase = Math.max(0, round((order.retention.withholdingBase || 0) + sign * base, precision));
  });
};

/** Build the bill lines and check them. @throws {ApiError} 400 with what is wrong */
const buildLines = (source, request, docs) => {
  const checks = [];
  const seen = new Set();
  const lines = request.map((line, index) => {
    const label = `Baris ${index + 1}`;
    if (line.goodsReceipt || line.goodsReceiptItem) {
      const receipt = docs.receipts.get(String(line.goodsReceipt));
      const rItem = receipt && receipt.items.id(line.goodsReceiptItem);
      if (!rItem) throw new ApiError(httpStatus.BAD_REQUEST, `${label}: baris penerimaan tidak ditemukan`);
      if (receipt.status !== GR_STATUS.POSTED) {
        throw new ApiError(httpStatus.BAD_REQUEST, `${label}: ${receipt.transactionNumber} belum dikonfirmasi`);
      }
      const order = docs.orders.get(String(receipt.purchaseOrder));
      const poItem = order.items.id(rItem.purchaseOrderItem);
      const dup = `r:${rItem._id}`;
      if (seen.has(dup)) throw new ApiError(httpStatus.BAD_REQUEST, `${label}: baris penerimaan dobel`);
      seen.add(dup);
      const open = qty(rItem.receivedQty - rItem.billedQty);
      const quantity = line.quantity ?? open;
      checks.push({
        label: `${label} (${receipt.transactionNumber})`,
        vendor: idOf(receipt.vendor),
        termKey: termKey(order.termSnapshot),
        fromReceipt: true,
        open,
        quantity,
      });
      return {
        purchaseOrder: order._id,
        purchaseOrderItem: poItem._id,
        priceRevision: poItem.priceRevision || 0,
        goodsReceipt: receipt._id,
        goodsReceiptItem: rItem._id,
        product: idOf(poItem.product),
        account: idOf(poItem.account),
        description: poItem.description,
        unit: idOf(poItem.unit),
        quantity,
        // A vendor bill based on a receipt must use the price and tax agreed in its PO/SPK.
        // The only editable monetary value here is derived from the ordered quantity.
        unitPrice: poItem.unitPrice,
        tax: idOf(poItem.tax),
        taxes: (poItem.taxes || []).map(idOf),
        taxRules: (poItem.taxDetails || []).map((detail) => ({
          tax: idOf(detail.tax),
          name: detail.name,
          account: idOf(detail.account),
          rate: detail.rate,
          dppNumerator: detail.dppNumerator,
          dppDenominator: detail.dppDenominator,
          impact: detail.impact,
        })),
        advanceLine: poItem.schedule && poItem.schedule.kind === SCHEDULE_KIND.ADVANCE,
        retentionAmount: retentionOfLine(poItem, quantity),
      };
    }
    if (line.purchaseOrder || line.purchaseOrderItem) {
      const order = docs.orders.get(String(line.purchaseOrder));
      const poItem = order && order.items.id(line.purchaseOrderItem);
      if (!poItem) throw new ApiError(httpStatus.BAD_REQUEST, `${label}: baris PO/SPK tidak ditemukan`);
      if (!PO_BILLABLE_STATUSES.includes(order.status)) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          `${label}: ${order.transactionNumber} belum berlaku atau sudah dibatalkan`
        );
      }
      const dup = `o:${poItem._id}`;
      if (seen.has(dup)) throw new ApiError(httpStatus.BAD_REQUEST, `${label}: baris PO/SPK dobel`);
      seen.add(dup);
      const open = qty(poItem.quantity - poItem.billedQty);
      const quantity = line.quantity ?? open;
      checks.push({
        label: `${label} (${order.transactionNumber})`,
        vendor: idOf(order.vendor),
        termKey: termKey(order.termSnapshot),
        fromOrder: true,
        billOnly: isBillOnly(poItem),
        withReceipt: order.withReceipt,
        waitingAdvance:
          order.status === PO_STATUS.WAITING_ADVANCE &&
          order.items.some((item) => item.schedule && item.schedule.kind === SCHEDULE_KIND.ADVANCE),
        isAdvance: !!(poItem.schedule && poItem.schedule.kind === SCHEDULE_KIND.ADVANCE),
        open,
        quantity,
      });
      return {
        purchaseOrder: order._id,
        purchaseOrderItem: poItem._id,
        priceRevision: poItem.priceRevision || 0,
        product: idOf(poItem.product),
        account: idOf(poItem.account),
        description: poItem.description,
        unit: idOf(poItem.unit),
        quantity,
        // Never accept client supplied price or tax for an order backed bill.
        unitPrice: poItem.unitPrice,
        tax: idOf(poItem.tax),
        taxes: (poItem.taxes || []).map(idOf),
        taxRules: (poItem.taxDetails || []).map((detail) => ({
          tax: idOf(detail.tax),
          name: detail.name,
          account: idOf(detail.account),
          rate: detail.rate,
          dppNumerator: detail.dppNumerator,
          dppDenominator: detail.dppDenominator,
          impact: detail.impact,
        })),
        advanceLine: poItem.schedule && poItem.schedule.kind === SCHEDULE_KIND.ADVANCE,
        retentionAmount: retentionOfLine(poItem, quantity),
      };
    }
    checks.push({ label, quantity: line.quantity, product: line.product, account: line.account, unitPrice: line.unitPrice });
    return {
      product: line.product || null,
      account: line.account || null,
      description: line.description || '',
      unit: line.unit || null,
      quantity: line.quantity,
      unitPrice: line.unitPrice ?? 0,
      tax: line.tax || null,
    };
  });
  const errors = checkBillLines(source, checks);
  if (errors.length) throw new ApiError(httpStatus.BAD_REQUEST, errors.join('. '));
  return lines;
};

/** Hold (sign 1) or release (sign -1) the billed quantities on the receipt and order lines. */
const holdBilled = (lines, docs, sign) => {
  lines.forEach((line) => {
    if (line.goodsReceiptItem) {
      const rItem = docs.receipts.get(key(line.goodsReceipt)).items.id(line.goodsReceiptItem);
      rItem.billedQty = Math.max(0, qty(rItem.billedQty + sign * line.quantity));
    }
    if (line.purchaseOrderItem) {
      const order = docs.orders.get(key(line.purchaseOrder));
      const poItem = order && order.items.id(line.purchaseOrderItem);
      if (poItem) poItem.billedQty = Math.max(0, qty(poItem.billedQty + sign * line.quantity));
    }
  });
};

const saveDocuments = async (docs, session) => {
  // eslint-disable-next-line no-restricted-syntax
  for (const doc of [...docs.receipts.values(), ...docs.orders.values()]) {
    // eslint-disable-next-line no-await-in-loop
    if (doc.isModified()) await doc.save({ session });
  }
};

/** Lines whose price differs from the order price by more than the tolerance. */
const findVariances = (lines, docs) =>
  lines
    .filter((line) => line.purchaseOrderItem)
    .map((line) => ({ line, poItem: docs.orders.get(key(line.purchaseOrder)).items.id(line.purchaseOrderItem) }))
    .filter(({ line, poItem }) => {
      const diff = Math.abs(line.unitPrice - poItem.unitPrice);
      return poItem.unitPrice === 0 ? diff > 0 : (diff / poItem.unitPrice) * 100 > PRICE_TOLERANCE_PERCENT;
    })
    .map(({ line, poItem }) => ({
      type: VARIANCE_TYPE.PRICE,
      purchaseOrder: line.purchaseOrder,
      purchaseOrderItem: line.purchaseOrderItem,
      expected: poItem.unitPrice,
      actual: line.unitPrice,
    }));

/**
 * The discount of the bill: the one given, else the share of the orders' discount that the billed quantities
 * carry (as a nominal amount).
 */
const discountOf = (data, lines, docs, precision) => {
  // For PO/SPK bills the approved order is the source of truth for the discount.
  const isManual = lines.every((line) => !line.purchaseOrderItem);
  if (isManual && (data.discountType !== undefined || data.discountValue !== undefined)) {
    return { type: data.discountType ?? null, value: data.discountValue ?? 0 };
  }
  const share = lines
    .filter((l) => l.purchaseOrderItem)
    .reduce((sum, l) => {
      const poItem = docs.orders.get(key(l.purchaseOrder)).items.id(l.purchaseOrderItem);
      const basis = poItem.billingBasis || poItem;
      return sum + (basis.quantity > 0 ? (basis.discountAmount * l.quantity) / basis.quantity : 0);
    }, 0);
  const value = round(share, precision);
  return value > 0 ? { type: AMOUNT_TYPE.NOMINAL, value } : { type: null, value: 0 };
};

/**
 * The freight (ongkir) of a PO-backed bill is the share of the approved order's freight.
 */
const freightOf = (data, lines, docs, precision) => {
  if (lines.every((line) => !line.purchaseOrderItem) && data.freightAmount !== undefined) {
    return Math.max(0, Number(data.freightAmount) || 0);
  }
  const share = lines
    .filter((l) => l.purchaseOrderItem)
    .reduce((sum, l) => {
      const poItem = docs.orders.get(key(l.purchaseOrder)).items.id(l.purchaseOrderItem);
      return sum + (poItem.quantity > 0 ? ((poItem.freightAmount || 0) * l.quantity) / poItem.quantity : 0);
    }, 0);
  return round(share, precision);
};

/** The term of the bill: the orders' (all the same), or the one chosen for a bill without order. */
const resolveTerm = async (data, lines, docs, site) => {
  const order = lines.find((l) => l.purchaseOrder) && docs.orders.get(key(lines.find((l) => l.purchaseOrder).purchaseOrder));
  if (order) return { paymentTerm: idOf(order.paymentTerm), termSnapshot: order.termSnapshot || null };
  if (!data.paymentTerm) return { paymentTerm: null, termSnapshot: null };
  const term = await paymentTermService.getPaymentTermById(data.paymentTerm, site);
  const { value, errors } = snapshotOf(term, {});
  if (errors.length) throw new ApiError(httpStatus.BAD_REQUEST, errors.join('; '));
  return { paymentTerm: idOf(term._id || term.id), termSnapshot: value };
};

/** Due date: the one given, else from the term (receipt or invoice date), else the vendor's days. */
const resolveDueDate = (data, termSnapshot, lines, docs, vendor) => {
  if (data.dueDate && lines.every((line) => !line.purchaseOrder)) return data.dueDate;
  const receiptDates = lines
    .filter((l) => l.goodsReceipt)
    .map((l) => docs.receipts.get(key(l.goodsReceipt)).transactionDate);
  const receiptDate = receiptDates.length ? new Date(Math.max(...receiptDates.map((d) => new Date(d).getTime()))) : null;
  const fromTerm = dueDateFor(termSnapshot, { invoiceDate: data.transactionDate, receiptDate });
  if (fromTerm) return fromTerm;
  const days = (vendor.mappingAccount && vendor.mappingAccount.defaultPaymentTerm) || 0;
  return moment(data.transactionDate).add(days, 'days').toDate();
};

/** Vendor of the bill: the one of its documents, or the one given for a bill without order. */
const resolveVendor = async (data, lines, docs, site, session) => {
  const first = lines.find((l) => l.purchaseOrder);
  const vendorId = first ? idOf(docs.orders.get(key(first.purchaseOrder)).vendor) : data.vendor;
  if (!vendorId) throw new ApiError(httpStatus.BAD_REQUEST, 'Pilih vendor');
  if (data.vendor && first && key(data.vendor) !== key(vendorId)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Vendor faktur berbeda dari vendor PO/penerimaan');
  }
  await common.getSupplier(vendorId, site);
  return Contact.findOne({ _id: vendorId, site }).session(session || null);
};

/** Price, due date, term and variances of a bill: everything `create` and `update` set from the lines. */
const priceBill = async (data, lines, docs, vendor, site) => {
  const precision = await common.getPrecision(site);
  const firstOrder = lines.find((l) => l.purchaseOrder);
  const isPriceIncludeTax = firstOrder
    ? docs.orders.get(key(firstOrder.purchaseOrder)).isPriceIncludeTax
    : data.isPriceIncludeTax ?? false;
  const discount = discountOf(data, lines, docs, precision);
  if (
    Number(data.withholdingValue) > 0 &&
    lines.some((line) => (line.taxRules || []).some((tax) => tax.impact === 'deduct'))
  )
    throw new ApiError(httpStatus.BAD_REQUEST, 'PPh sudah diwariskan per item; jangan potong ulang pada header faktur');
  const backed = [...new Set(lines.filter((line) => line.purchaseOrder).map((line) => key(line.purchaseOrder)))].map((id) =>
    docs.orders.get(id)
  );
  const separate = backed.length > 0 && backed.every((order) => order.freightSeparate === true);
  if (backed.some((order) => order.freightSeparate === true) && !separate)
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pisahkan faktur pesanan legacy dan pesanan dengan ongkir terpisah');
  let shipping = [];
  let history = [];
  if (separate) {
    history = await PurchaseBill.find({
      site,
      purchaseOrders: { $in: backed.map((order) => order._id) },
      ...(data.currentBillId ? { _id: { $ne: data.currentBillId } } : {}),
    })
      .setOptions({ autopopulate: false })
      .session(data.session || null)
      .lean();
  }
  const priced = await common.priceDocument(
    {
      items: lines,
      isPriceIncludeTax,
      discountType: discount.type,
      discountValue: discount.value,
      withholdingType: data.withholdingType ?? null,
      withholdingValue: data.withholdingValue ?? 0,
      freightAmount: separate ? 0 : freightOf(data, lines, docs, precision),
    },
    site
  );
  if (separate) {
    reconcileBillTaxes(priced, docs.orders, history, precision);
    discount.type = priced.discountAmount > 0 ? AMOUNT_TYPE.NOMINAL : null;
    discount.value = priced.discountAmount;
    const receipts = await GoodsReceipt.find({ site, purchaseOrder: { $in: backed.map((order) => order._id) } })
      .setOptions({ autopopulate: false })
      .session(data.session || null)
      .lean();
    shipping = backed.flatMap((order) => receiptInvoiceFreight(order, priced.items, history, receipts, precision));
    const freight = round(
      shipping.reduce((sum, row) => sum + row.amount, 0),
      precision
    );
    priced.freightAmount = freight;
    ['total', 'grossTotal', 'finalAmount'].forEach((field) => {
      priced[field] = round(priced[field] + freight, precision);
    });
  }
  const term = await resolveTerm(data, lines, docs, site);
  return {
    ...priced,
    ...(separate ? { freightSeparate: true, shipping } : {}),
    isPriceIncludeTax,
    discountType: discount.type,
    discountValue: discount.value,
    withholdingType: data.withholdingType ?? null,
    withholdingValue: data.withholdingValue ?? 0,
    remainingAmount: priced.finalAmount,
    ...term,
    dueDate: resolveDueDate(data, term.termSnapshot, lines, docs, vendor),
    purchaseOrders: [
      ...new Set(
        lines
          .map((l) => l.purchaseOrder)
          .filter(Boolean)
          .map(String)
      ),
    ],
    goodsReceipts: [
      ...new Set(
        lines
          .map((l) => l.goodsReceipt)
          .filter(Boolean)
          .map(String)
      ),
    ],
    // PO/SPK based bills are priced from the order. The invoice's nominal total is not user-entered;
    // only line price variance is relevant and is confirmed during verification.
    variances: [
      ...findVariances(priced.items, docs),
      ...(lines.every((line) => !line.purchaseOrderItem)
        ? findTotalVariance(priced.grossTotal ?? priced.total, data.vendorInvoiceTotal)
        : []),
    ],
  };
};

/** For a PO/SPK bill, the vendor's total is a comparison only; it must match the approved order price. */
const assertOrderInvoiceTotal = (lines, total, vendorInvoiceTotal, precision) => {
  if (!lines.some((line) => line.purchaseOrderItem) || vendorInvoiceTotal === undefined || vendorInvoiceTotal === null)
    return;
  if (round(Number(vendorInvoiceTotal), precision) !== round(Number(total), precision)) {
    throw new ApiError(
      httpStatus.CONFLICT,
      'Total invoice vendor berbeda dari hitungan PO/SPK. Ajukan perubahan harga PO/SPK dan tunggu persetujuan sebelum menyimpan faktur.'
    );
  }
};

/** Accounts typed on lines must be postable accounts of the site. */
const assertLineAccounts = async (lines, site) => {
  const direct = lines.filter((line) => line.purchaseOrder && !line.goodsReceipt && !line.advanceLine);
  if (direct.length) {
    const tracked = await Product.exists({
      site,
      _id: { $in: direct.map((line) => idOf(line.product)).filter(Boolean) },
      'inventoryInfo.isTracked': true,
    });
    // DP is bill-only and may refer to a stocked product. Its order schedule identifies it in buildLines.
    if (tracked && direct.some((line) => !line.advanceLine))
      throw new ApiError(httpStatus.BAD_REQUEST, 'Barang stok wajib diterima melalui FPB');
  }
  const accounts = [...new Set(lines.filter((l) => !l.purchaseOrderItem && l.account).map((l) => String(l.account)))];
  // eslint-disable-next-line no-restricted-syntax
  for (const account of accounts) {
    // eslint-disable-next-line no-await-in-loop
    await common.assertAccountInSite(account, site);
  }
  if (accounts.length) await assertPostableAccounts(accounts);
};

const resolveWithholdingAccount = async (data, fallback, site) => {
  const account =
    data.withholdingAccount !== undefined ? data.withholdingAccount || null : idOf(fallback && fallback.withholdingAccount);
  if (account) {
    await common.assertAccountInSite(account, site);
    await assertPostableAccounts([account]);
  }
  return {
    withholdingAccount: account,
    withholdingTaxCode: data.withholdingTaxCode ?? (fallback && fallback.withholdingTaxCode) ?? '',
  };
};

/**
 * Clear the unbilled payable of the order lines that a verified bill covers, in proportion to the quantity and
 * on the running total (so bills in parts clear exactly what the receipts accrued). Lines without order clear
 * nothing.
 * @returns {Array<number>} amount cleared per bill line
 */
const clearAccrual = (billItems, docs, separate = false) =>
  billItems.map((line) => {
    if (!line.purchaseOrderItem) return 0;
    const poItem = docs.orders.get(key(line.purchaseOrder)).items.id(line.purchaseOrderItem);
    const receiptItem = line.goodsReceipt ? docs.receipts.get(key(line.goodsReceipt)).items.id(line.goodsReceiptItem) : null;
    const capitalizeDiscount = receiptItem?.capitalizeDiscount === true;
    // Price changes leave historical bill clearings untouched. Clear the current PO value for this bill's
    // newly covered quantity, capped by the receipt's remaining unbilled accrual.
    const { clearedQty, cleared } = accrualToClear(poItem, line.quantity, {
      freightSeparate: separate && !!line.goodsReceipt,
      capitalizeDiscount,
    });
    const actualCleared =
      separate && line.goodsReceipt
        ? round(Number(line.amount || 0) - (capitalizeDiscount ? Number(line.discountAmount || 0) : 0), 2)
        : cleared;
    poItem.clearedQty = clearedQty;
    poItem.accrualClearedAmount = round(poItem.accrualClearedAmount + actualCleared, 2);
    return actualCleared;
  });

/** Take back the accrual that a verified bill cleared (when the bill is voided). */
const restoreAccrual = (billItems, docs) => {
  billItems.forEach((line) => {
    if (!line.purchaseOrderItem) return;
    const order = docs.orders.get(key(line.purchaseOrder));
    const poItem = order && order.items.id(line.purchaseOrderItem);
    if (!poItem) return;
    poItem.clearedQty = Math.max(0, qty(poItem.clearedQty - line.quantity));
    poItem.accrualClearedAmount = Math.max(0, round(poItem.accrualClearedAmount - (line.accrualCleared || 0), 2));
  });
};

/** A fully prepaid order without receipt has no later bill for its zero-value physical line. */
const syncFullyPrepaidNoReceipt = (billItems, docs, sign) => {
  const orderIds = new Set(billItems.filter((line) => isAdvanceLine(line, docs)).map((line) => key(line.purchaseOrder)));
  orderIds.forEach((orderId) => {
    const order = docs.orders.get(orderId);
    if (!order || order.withReceipt !== false || !order.termSnapshot || order.termSnapshot.advanceType !== 'full') return;
    order.items.forEach((item) => {
      if (isBillOnly(item) || item.amount !== 0 || (item.freightAmount || 0) !== 0) return;
      // eslint-disable-next-line no-param-reassign
      item.billedQty = sign > 0 ? item.quantity : 0;
      // eslint-disable-next-line no-param-reassign
      item.clearedQty = sign > 0 ? item.quantity : 0;
    });
  });
};

const resolveBillAccounts = async (
  bill,
  vendor,
  { itemAccounts, expensedDiscount, accrued, inventoryPriceAdjustment },
  site
) => ({
  items: itemAccounts,
  inventoryPriceAdjustment,
  payable:
    idOf(vendor.mappingAccount && vendor.mappingAccount.apAccount) ||
    (await common.getMappedAccount(site, 'accounts_payable')),
  discount: expensedDiscount > 0 ? await common.getMappedAccount(site, 'purchase_discount') : null,
  withholding:
    bill.withholdingAmount > 0
      ? idOf(bill.withholdingAccount) || (await common.getMappedAccount(site, 'purchase_withholding_payable'))
      : null,
  accrual: accrued ? await common.getMappedAccount(site, 'purchase_unbilled_payable') : null,
  retention: bill.retentionAmount > 0 ? await common.getMappedAccount(site, 'purchase_retention_payable') : null,
});

/** Paid DP requests and exact amounts this bill will apply, without writing to them. */
const advanceApplicationsForBill = async (bill, docs, site, session) => {
  // eslint-disable-next-line global-require
  const { PurchasePaymentRequest } = require('../purchasePayment/paymentRequest.model');
  // eslint-disable-next-line global-require
  const { PAYMENT_REQUEST_KIND, PAYMENT_REQUEST_STATUS } = require('../purchasePayment/paymentRequest.constant');
  const precision = await common.getPrecision(site);
  let remainingAmount = Number(bill.remainingAmount ?? bill.finalAmount) || 0;
  const applications = [];

  // eslint-disable-next-line no-restricted-syntax
  for (const orderId of (bill.purchaseOrders || []).map(String)) {
    const order = docs.orders.get(orderId);
    if (order) {
      // eslint-disable-next-line no-await-in-loop
      const requests = await PurchasePaymentRequest.find({
        site,
        purchaseOrder: order._id,
        kind: PAYMENT_REQUEST_KIND.DP,
        status: PAYMENT_REQUEST_STATUS.PAID,
      })
        .sort({ transactionDate: 1 })
        .session(session || null);
      const planned = planAdvanceApplications({ bill, order, requests, remainingAmount, precision });
      applications.push(...planned.map((application) => ({ ...application, order })));
      remainingAmount = Math.max(
        0,
        round(remainingAmount - planned.reduce((sum, application) => sum + application.amount, 0), precision)
      );
    }
  }

  return applications;
};

/**
 * Use the paid down payments of the bill's orders: each order gives its share (bill / order) of what was paid, or,
 * when the down payment is billed apart from the instalments, only what its down payment lines hold. Posted as
 * credit applications (Dr accounts payable, Cr advance) dated with the bill.
 */
const applyAdvances = async (bill, docs, site, actorId, session) => {
  const applications = await advanceApplicationsForBill(bill, docs, site, session);
  // eslint-disable-next-line no-restricted-syntax
  for (const { request, amount } of applications) {
    // eslint-disable-next-line no-await-in-loop
    await credit.applyAdvance(bill, request, amount, bill.transactionDate, actorId, session);
  }
};

/**
 * Verify a draft bill inside the caller's transaction: the journal is posted (expense or inventory, unbilled
 * payable cleared, input VAT; accounts payable, discount and PPh credited), paid down payments of its orders are
 * used and the orders' status follows.
 */
const verifyInSession = async (bill, { acknowledgeVariance = false } = {}, site, actor, session) => {
  common.assertStatus(bill, BILL_EDITABLE_STATUSES, 'Hanya faktur draf yang bisa diverifikasi');
  await assertNoPendingPriceChange(bill.purchaseOrders, site, session);
  // the vendor's papers must be on the bill; the answer names each missing field so the screen can mark it
  const missing = [...verificationErrors(bill), ...billDateErrors(bill)];
  if (missing.length > 0) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Lengkapi data faktur sebelum diverifikasi: ${missing.map((e) => e.message).join('; ')}`,
      missing
    );
  }
  await assertUniqueVendorInvoice(bill, session);
  assertDifferentUser(
    bill.createdBy,
    actor,
    'Faktur harus diverifikasi oleh orang yang berbeda dari pembuatnya',
    await common.getSegregationOfDuties(site)
  );
  if (bill.variances.length > 0 && !acknowledgeVariance) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Harga faktur berbeda dari PO/SPK pada ${bill.variances.length} baris. Konfirmasi selisih (acknowledgeVariance) untuk melanjutkan`,
      bill.variances
    );
  }
  await common.assertPeriodOpen(bill.transactionDate, site);

  const vendor = await Contact.findOne({ _id: idOf(bill.vendor), site }).session(session);
  const docs = await loadDocuments(bill.items, site, session);
  const cleared = clearAccrual(bill.items, docs, bill.freightSeparate === true);
  cleared.forEach((amount, index) => {
    // eslint-disable-next-line no-param-reassign
    bill.items[index].accrualCleared = amount;
  });

  const itemAccounts = await resolveItemAccounts(bill.items, site, session);
  // faktur DP: a down payment line is a prepayment (Dr Uang Muka Pembelian, its discount lowers it); the receipts of
  // the order move it to the cost of what they receive
  const advanceLine = bill.items.map((item) => isAdvanceLine(item, docs));
  const assetAdvanceLine = bill.items.map(
    (item, index) => advanceLine[index] && docs.orders.get(key(item.purchaseOrder)).withReceipt !== false
  );
  if (assetAdvanceLine.some(Boolean)) {
    const advanceAccount = await common.getMappedAccount(site, 'purchase_advance_payment');
    assetAdvanceLine.forEach((isAdvance, index) => {
      if (isAdvance)
        itemAccounts[index] = { ...itemAccounts[index], expenseAccount: advanceAccount, capitalizeDiscount: true };
    });
  }
  bill.items.forEach((item, index) => {
    // eslint-disable-next-line no-param-reassign
    item.advanceCost = assetAdvanceLine[index]
      ? round(item.amount - (item.discountAmount || 0) + (item.freightAmount || 0), 2)
      : 0;
  });
  addAdvancePosted(bill.items, docs, 1);
  syncFullyPrepaidNoReceipt(bill.items, docs, 1);
  addRetentionHeld(bill, docs, 1, await common.getPrecision(site));
  const expensedDiscount = round(
    bill.items.reduce(
      (sum, item, index) =>
        sum + (itemAccounts[index].isInventory || itemAccounts[index].capitalizeDiscount ? 0 : item.discountAmount),
      0
    ),
    2
  );
  const journalItems = bill.items.map((item, index) => ({
    expenseAccount: itemAccounts[index].expenseAccount,
    isInventory: itemAccounts[index].isInventory,
    taxAccount: itemAccounts[index].taxAccount,
    taxAccounts: itemAccounts[index].taxAccounts,
    amount: item.amount,
    discountAmount: item.discountAmount,
    freightAmount: bill.freightSeparate ? 0 : item.freightAmount || 0,
    taxAmount: item.taxAmount,
    capitalizeDiscount: !!(itemAccounts[index].isInventory || itemAccounts[index].capitalizeDiscount),
    accrualCleared: item.accrualCleared,
  }));
  if (bill.freightSeparate) {
    bill.shippingClearings = [];
    bill.shippingAllocations = [];
    for (const shipping of bill.shipping || []) {
      const order = docs.orders.get(key(shipping.poId));
      // A repriced plan retains posted allocations and distributes only its unbilled remainder.
      const shares = order.items.some(
        (item) => !item.billOnly && item.kind !== 'SERVICE' && item.freightBilledAmount !== undefined
      )
        ? (() => {
            const items = order.items.filter((item) => !item.billOnly && item.kind !== 'SERVICE');
            const weights = items.map((item) =>
              Math.max(0, Number(item.freightAmount || 0) - Number(item.freightBilledAmount || 0))
            );
            const amounts = allocate(shipping.amount, weights, 2);
            return items.map((item, index) => ({ item, amount: amounts[index] })).filter((share) => share.amount > 0);
          })()
        : freightShares(order, shipping.amount, await common.getPrecision(site));
      const resolved = await resolveItemAccounts(
        shares.map(({ item }) => item || {}),
        site,
        session,
        { freight: true }
      );
      shares.forEach(({ item, amount }, index) => {
        const accruedFreight = !!item && order.withReceipt !== false && resolved[index].isInventory;
        journalItems.push({
          expenseAccount: resolved[index].expenseAccount,
          amount,
          capitalizeDiscount: true,
          accrualCleared: accruedFreight ? amount : 0,
        });
        if (item) {
          if (item.freightBilledAmount !== undefined) item.freightBilledAmount = round(item.freightBilledAmount + amount, 2);
          bill.shippingAllocations.push({ poId: order._id, itemId: item._id, amount });
        }
        if (accruedFreight) {
          item.accrualClearedAmount = round(item.accrualClearedAmount + amount, 2);
          bill.shippingClearings.push({ poId: order._id, itemId: item._id, amount });
        }
      });
    }
  }
  const inventoryPriceAdjustment = hasInventoryPriceVariance(journalItems)
    ? await common.getMappedAccount(site, 'purchase_inventory_adjustment')
    : null;
  const accounts = await resolveBillAccounts(
    bill,
    vendor,
    {
      itemAccounts,
      expensedDiscount,
      accrued: journalItems.some((item) => item.accrualCleared > 0),
      inventoryPriceAdjustment,
    },
    site
  );
  const description = `Faktur pembelian ${bill.transactionNumber}${
    bill.vendorInvoiceNumber ? ` (${bill.vendorInvoiceNumber})` : ''
  }`;
  let transactionDetail;
  try {
    transactionDetail = buildBillJournalLines({
      items: journalItems,
      accounts,
      amounts: bill,
      description,
    });
  } catch (error) {
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, error.message);
  }
  const journal = await journalService.createJournalTransaction(
    {
      site,
      transactionDate: bill.transactionDate,
      notes: description,
      transactionDetail,
      sourceType: JOURNAL_SOURCE.BILL,
      sourceId: bill._id,
      tags: bill.tags,
    },
    session,
    actor.id
  );

  await saveDocuments(docs, session);
  Object.assign(bill, {
    journalTransaction: journal._id,
    payableAccount: accounts.payable,
    status: BILL_STATUS.VERIFIED,
    paidAmount: 0,
    remainingAmount: bill.finalAmount,
    verifiedAt: new Date(),
    verifiedBy: actor.id,
    updatedBy: actor.id,
  });
  if (bill.variances.length > 0) Object.assign(bill, { varianceAcknowledgedBy: actor.id });
  await bill.save({ session });

  await applyAdvances(bill, docs, site, actor.id, session);
  await bill.save({ session });
  await orderService.refreshOrderStatus(bill.purchaseOrders, site, session);
  logger.info('Faktur vendor diverifikasi dan dijurnal', {
    id: bill.id,
    transactionNumber: bill.transactionNumber,
    journal: journal.id,
    finalAmount: bill.finalAmount,
    advanceApplied: bill.creditAppliedAmount,
  });
  return bill;
};

/**
 * Record a vendor bill (DRAFT) from receipts, from orders without receipts, or without order. The billed
 * quantities are held on the receipt and order lines in the same transaction. With `post` the bill is verified
 * at once.
 */
const createPurchaseBill = async (data, site, actor) => {
  const session = await mongoose.startSession();
  const canonical = (value) => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object' && !(value instanceof Date))
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((field) => [field, canonical(value[field])])
      );
    return value;
  };
  const requestHash = data.idempotencyKey
    ? crypto
        .createHash('sha256')
        .update(JSON.stringify(canonical(data)))
        .digest('hex')
    : null;
  const replay = async (querySession = null) => {
    if (!data.idempotencyKey) return null;
    const existing = await PurchaseBill.findOne({ site, idempotencyKey: data.idempotencyKey }).session(querySession);
    if (existing && existing.idempotencyHash !== requestHash)
      throw new ApiError(httpStatus.CONFLICT, 'Idempotency key sudah dipakai untuk payload faktur berbeda');
    return existing;
  };
  try {
    let result;
    await session.withTransaction(async () => {
      const existing = await replay(session);
      if (existing) {
        result = existing;
        return;
      }
      await assertTagsBelongToSite(data.tags, site, session);
      const raw = [
        ...(data.items || []),
        ...(data.goodsReceipts || []).map((id) => ({ goodsReceipt: id })),
        ...(data.purchaseOrders || []).map((id) => ({ purchaseOrder: id })),
      ];
      const docs = await loadDocuments(raw, site, session);
      const lines = buildLines(data.source, expandRequest(data, docs), docs);
      await assertNoPendingPriceChange(
        lines.map((line) => line.purchaseOrder),
        site,
        session
      );
      await assertLineAccounts(lines, site);
      await common.assertItemReferences(lines, site);
      const vendor = await resolveVendor(data, lines, docs, site, session);
      await assertUniqueVendorInvoice({ site, vendor: vendor._id, vendorInvoiceNumber: data.vendorInvoiceNumber }, session);
      const priced = await priceBill({ ...data, session }, lines, docs, vendor, site);
      holdBilled(lines, docs, 1);
      assertOrderInvoiceTotal(
        lines,
        priced.grossTotal ?? priced.total,
        data.vendorInvoiceTotal,
        await common.getPrecision(site)
      );
      const withholding = await resolveWithholdingAccount(data, null, site);
      await saveDocuments(docs, session);

      const transactionNumber = await generatePurchaseNumber(site, 'bill', { session });
      const [bill] = await PurchaseBill.create(
        [
          {
            site,
            ...(data.idempotencyKey ? { idempotencyKey: data.idempotencyKey, idempotencyHash: requestHash } : {}),
            transactionNumber,
            transactionDate: data.transactionDate,
            vendorInvoiceNumber: data.vendorInvoiceNumber,
            vendorInvoiceTotal: data.vendorInvoiceTotal ?? null,
            taxInvoiceNumber: data.taxInvoiceNumber,
            vendor: vendor._id,
            source: data.source,
            ...priced,
            ...withholding,
            tags: data.tags,
            memo: data.memo,
            status: BILL_STATUS.DRAFT,
            createdBy: actor.id,
            updatedBy: actor.id,
          },
        ],
        { session }
      );
      if (data.post) await verifyInSession(bill, { acknowledgeVariance: data.acknowledgeVariance }, site, actor, session);

      result = bill;
    });
    logger.info('Faktur vendor dicatat', { id: result.id, source: data.source, status: result.status });
    return result;
  } catch (error) {
    if (error.code === 11000 && data.idempotencyKey) {
      const existing = await replay();
      if (existing) return existing;
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

/**
 * The numbers a new bill would get from this request, worked out exactly as `createPurchaseBill` does (same lines,
 * prices, discount share, tax, withholding, term and due date) but without saving anything. The form shows them
 * before the bill is recorded, so the screen and the saved bill agree.
 * Paid down-payment applications are returned separately for the preview; `finalAmount` stays before DP so the
 * saved bill's established amount contract does not change.
 */
const previewPurchaseBill = async (data, site) => {
  const raw = [
    ...(data.items || []),
    ...(data.goodsReceipts || []).map((id) => ({ goodsReceipt: id })),
    ...(data.purchaseOrders || []).map((id) => ({ purchaseOrder: id })),
  ];
  const docs = await loadDocuments(raw, site);
  const lines = buildLines(data.source, expandRequest(data, docs), docs);
  const pendingPriceChange = await pendingPriceChangeOf(
    lines.map((line) => line.purchaseOrder),
    site
  );
  await assertLineAccounts(lines, site);
  await common.assertItemReferences(lines, site);
  const vendor = await resolveVendor(data, lines, docs, site);
  // the documents are only held in memory here; they are never saved
  const priced = await priceBill(data, lines, docs, vendor, site);
  const withholding = await resolveWithholdingAccount(data, null, site);
  const precision = await common.getPrecision(site);
  const previewBill = { ...priced, remainingAmount: priced.finalAmount };
  const advanceApplications = await advanceApplicationsForBill(previewBill, docs, site);
  const advanceDeductionAmount = round(
    advanceApplications.reduce((sum, application) => sum + application.amount, 0),
    precision
  );
  return {
    source: data.source,
    vendor: { id: String(vendor._id), displayName: vendor.displayName },
    transactionDate: data.transactionDate,
    dueDate: priced.dueDate,
    paymentTerm: priced.paymentTerm,
    termSnapshot: priced.termSnapshot,
    isPriceIncludeTax: priced.isPriceIncludeTax,
    items: priced.items,
    subtotal: priced.subtotal,
    discountType: priced.discountType,
    discountValue: priced.discountValue,
    discountAmount: priced.discountAmount,
    // DPP: what the tax is counted on (total before tax)
    taxBase: round(priced.subtotal - priced.discountAmount, precision),
    taxAmount: priced.taxAmount,
    total: priced.total,
    grossTotal: priced.grossTotal,
    freightAmount: priced.freightAmount,
    freightSeparate: priced.freightSeparate,
    shipping: priced.shipping,
    // held back until the maintenance period is over (Cr Hutang Retensi); the PPh is worked out on the base less it
    retentionAmount: priced.retentionAmount || 0,
    withholdingType: priced.withholdingType,
    withholdingValue: priced.withholdingValue,
    withholdingAmount: priced.withholdingAmount,
    ...withholding,
    // accounts payable of the bill (before paid down payments are applied on verify)
    finalAmount: priced.finalAmount,
    // Paid DPs expected to be applied automatically at verification; `finalAmount` remains the pre-DP amount.
    advanceDeductionAmount,
    payableAfterAdvance: Math.max(0, round(priced.finalAmount - advanceDeductionAmount, precision)),
    advanceApplications: advanceApplications.map(({ order, request, amount }) => ({
      purchaseOrder: { id: String(order._id), transactionNumber: order.transactionNumber },
      paymentRequest: { id: String(request._id), transactionNumber: request.transactionNumber },
      amount,
    })),
    vendorInvoiceTotal: data.vendorInvoiceTotal ?? null,
    variances: priced.variances,
    purchaseOrders: priced.purchaseOrders,
    goodsReceipts: priced.goodsReceipts,
    paymentStages: paymentStagesForLines(priced.items, docs.orders),
    priceChangePending: !!pendingPriceChange,
    advanceOnlyPriceChangeEligible:
      data.source === BILL_SOURCE.ORDER &&
      docs.orders.size === 1 &&
      [...docs.orders.values()].some(advanceOnlyPriceChangeEligible) &&
      priced.items.length > 0 &&
      priced.items.every((line) => isAdvanceLine(line, docs)),
    pendingPriceChange: pendingPriceChange
      ? { id: String(pendingPriceChange._id), purchaseOrder: String(pendingPriceChange.purchaseOrder) }
      : null,
    precision,
  };
};

/** Rate (percent) of each tax id, for the prices of the billing sources. */
const taxRatesOf = async (taxIds, site) => {
  const ids = [...new Set(taxIds.filter(Boolean).map((t) => String(idOf(t))))];
  const taxes = ids.length
    ? await Tax.find({ _id: { $in: ids }, site })
        .setOptions({ autopopulate: false })
        .lean()
    : [];
  const rates = new Map(taxes.map((t) => [String(t._id), t.rate]));
  return (tax) => (tax ? rates.get(String(idOf(tax))) || 0 : 0);
};

/** Description (keterangan) of the term master of each order's term, read once for the billing sources. */
const termDescriptionsOf = async (orders, site) => {
  const ids = [
    ...new Set(
      orders
        .map((o) => o.termSnapshot && o.termSnapshot.paymentTerm)
        .filter(Boolean)
        .map(String)
    ),
  ];
  const terms = ids.length
    ? await PaymentTerm.find({ _id: { $in: ids }, site })
        .setOptions({ autopopulate: false })
        .select('description')
        .lean()
    : [];
  const descriptions = new Map(terms.map((t) => [String(t._id), t.description || '']));
  return (snapshot) => (snapshot && snapshot.paymentTerm && descriptions.get(String(snapshot.paymentTerm))) || '';
};

/** Price fields of an order line for a billing source: unit price, tax and its rate, discount per unit. */
const priceOf = (poItem, rateOf) =>
  poItem
    ? {
        purchaseOrderItem: poItem._id,
        priceRevision: poItem.priceRevision || 0,
        unitPrice: poItem.unitPrice,
        tax: idOf(poItem.tax),
        taxes: (poItem.taxes || []).map(idOf),
        taxDetails: poItem.taxDetails || [],
        taxRate: rateOf(poItem.tax),
        discountPerUnit: poItem.quantity > 0 ? (poItem.discountAmount || 0) / poItem.quantity : 0,
        schedule: poItem.schedule,
      }
    : {};

/** Open lines of an order that match `which`, with their prices. */
const openOrderLines = (order, rateOf, which, precision) =>
  order.items
    .filter(which)
    .map((i) => {
      const displayItem = cbdBillDisplayOf(order, i, precision);
      return {
        ...(i.toJSON ? i.toJSON() : i),
        ...priceOf(i, rateOf),
        purchaseOrder: order._id,
        open: qty(i.quantity - i.billedQty),
        ...(displayItem ? { displayItem } : {}),
      };
    })
    .filter((i) => i.open > 0);

/**
 * What can still be billed for a vendor: posted receipts with open lines (`RECEIPT`), or sent orders without
 * receipts and the bill-only lines of other orders (`ORDER`), each with its term so the frontend can keep one term.
 * `purchaseOrder` (ORDER only, the "Catat faktur DP" button of an order): that order first and `selected`, with the
 * other orders of its vendor and term that may be billed with it.
 */
const getBillableSources = async (site, { vendor, source, purchaseOrder }) => {
  const precision = await getDecimalPrecision(site);
  const filter = { site };
  if (vendor) filter.vendor = vendor;
  let picked = null;
  if (purchaseOrder && source === BILL_SOURCE.ORDER) {
    picked = await PurchaseOrder.findOne({ _id: purchaseOrder, site }).setOptions({ autopopulate: false });
    if (!picked) throw new ApiError(httpStatus.NOT_FOUND, 'PO/SPK tidak ditemukan');
    filter.vendor = idOf(picked.vendor);
  }
  if (source === BILL_SOURCE.RECEIPT) {
    const receipts = await GoodsReceipt.find({ ...filter, status: GR_STATUS.POSTED }).sort({ transactionDate: 1 });
    const orderIds = [...new Set(receipts.map((r) => String(r.purchaseOrder)))];
    const orders = await PurchaseOrder.find({ _id: { $in: orderIds }, site }).setOptions({ autopopulate: false });
    const orderOf = new Map(orders.map((o) => [String(o._id), o]));
    const rateOf = await taxRatesOf(
      orders.flatMap((o) => o.items.map((i) => i.tax)),
      site
    );
    const descriptionOf = await termDescriptionsOf(orders, site);
    return receipts
      .map((r) => {
        const order = orderOf.get(String(r.purchaseOrder));
        const lines = r.items
          .map((i) => ({
            ...i.toJSON(),
            ...priceOf(order && order.items.id(i.purchaseOrderItem), rateOf),
            open: qty(i.receivedQty - i.billedQty),
          }))
          .filter((i) => i.open > 0);
        return {
          id: r.id,
          transactionNumber: r.transactionNumber,
          transactionDate: r.transactionDate,
          kind: r.kind,
          vendor: r.vendor,
          purchaseOrder: order && { id: order.id, transactionNumber: order.transactionNumber },
          termKey: termKey(order && order.termSnapshot),
          termName: (order && order.termSnapshot && order.termSnapshot.name) || '',
          ...sourceTermOf(order && order.termSnapshot, {
            receiptDate: r.transactionDate,
            description: descriptionOf(order && order.termSnapshot),
          }),
          isPriceIncludeTax: !!(order && order.isPriceIncludeTax),
          lines,
          // bill-only lines of the order (shipping, down payment line) that can be added to this bill
          orderLines: order ? openOrderLines(order, rateOf, (i) => isBillOnly(i), precision) : [],
        };
      })
      .filter((r) => r.lines.length > 0);
  }
  const orders = await PurchaseOrder.find({ ...filter, status: { $in: PO_BILLABLE_STATUSES } }).sort({
    transactionDate: 1,
  });
  const rateOf = await taxRatesOf(
    orders.flatMap((o) => o.items.map((i) => i.tax)),
    site
  );
  const descriptionOf = await termDescriptionsOf(orders, site);
  return orders
    .map((o) => ({
      id: o.id,
      transactionNumber: o.transactionNumber,
      transactionDate: o.transactionDate,
      isService: o.isService,
      withReceipt: o.withReceipt,
      vendor: o.vendor,
      termKey: termKey(o.termSnapshot),
      termName: (o.termSnapshot && o.termSnapshot.name) || '',
      ...sourceTermOf(o.termSnapshot, { description: descriptionOf(o.termSnapshot) }),
      isPriceIncludeTax: !!o.isPriceIncludeTax,
      lines: openOrderLines(o, rateOf, (i) => o.withReceipt === false || isBillOnly(i), precision),
      selected: !!picked && String(o._id) === String(picked._id),
      advanceOnlyPriceChangeEligible: advanceOnlyPriceChangeEligible(o),
    }))
    .map((o) => ({
      ...o,
      // open DP lines (faktur DP): paid before anything of the order is received
      hasAdvance: o.lines.some((l) => l.schedule && l.schedule.kind === SCHEDULE_KIND.ADVANCE),
    }))
    .filter((o) => o.lines.length > 0)
    .filter((o) => !picked || o.termKey === termKey(picked.termSnapshot))
    .sort((a, b) => Number(b.selected) - Number(a.selected));
};

/** List bills. `overdue` lists unpaid bills past their due date; `payable` the ones that can still be paid. */
const getPurchaseBills = async (site, query = {}, options = {}) => {
  const scope = { site };
  if (query.type && query.type !== 'all') {
    scope.type = query.type;
  } else if (!query.type) {
    // Existing PurchaseBill records predate the discriminator and are vendor invoices.
    scope.$or = [{ type: BILL_TYPE.INVOICE }, { type: { $exists: false } }];
  }
  if (query.vendor) scope.vendor = query.vendor;
  if (query.tag) scope.tags = query.tag;
  if (query.source) scope.source = query.source;
  if (query.purchaseOrder) scope.purchaseOrders = query.purchaseOrder;
  if (query.goodsReceipt) scope.goodsReceipts = query.goodsReceipt;
  Object.assign(scope, periodFilter(query));
  const filter = { ...scope };
  if (query.search) {
    const vendors = await Contact.find({
      site,
      $or: [common.numberSearch(query.search, 'displayName'), common.numberSearch(query.search, 'companyName')],
    })
      .setOptions({ autopopulate: false })
      .select('_id')
      .lean();
    const search = {
      $or: [
        common.numberSearch(query.search),
        common.numberSearch(query.search, 'vendorInvoiceNumber'),
        { vendor: { $in: vendors.map((vendor) => vendor._id) } },
      ],
    };
    if (filter.$or) {
      filter.$and = [...(filter.$and || []), { $or: filter.$or }, search];
      delete filter.$or;
    } else {
      Object.assign(filter, search);
    }
  }
  if (query.status) filter.status = { $in: [].concat(query.status) };
  if (query.payable) {
    filter.status = { $in: BILL_PAYABLE_STATUSES };
    filter.remainingAmount = { $gt: 0 };
  }
  const now = new Date();
  const today = jakartaDay(now).toDate();
  if (query.overdue || query.displayStatus === BILL_DISPLAY_STATUS.OVERDUE) {
    filter.status = { $in: BILL_PAYABLE_STATUSES };
    filter.remainingAmount = { $gt: 0 };
    filter.dueDate = { $lt: today };
  } else if (query.displayStatus === BILL_DISPLAY_STATUS.UNPAID) {
    filter.status = { $in: BILL_PAYABLE_STATUSES };
    filter.remainingAmount = { $gt: 0 };
    filter.dueDate = { $gte: today };
  } else if (query.displayStatus === BILL_DISPLAY_STATUS.PAID) {
    filter.status = { $in: [...BILL_PAYABLE_STATUSES, BILL_STATUS.PAID] };
    filter.remainingAmount = { $lte: 0 };
  } else if (query.displayStatus === BILL_DISPLAY_STATUS.DRAFT || query.displayStatus === BILL_DISPLAY_STATUS.VOID) {
    filter.status = query.displayStatus;
  }
  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const sortBy = `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`;
  const open = { $and: [{ $in: ['$status', BILL_PAYABLE_STATUSES] }, { $gt: ['$remainingAmount', 0] }] };
  const overdue = { $and: [open, { $eq: [{ $type: '$dueDate' }, 'date'] }, { $lt: ['$dueDate', today] }] };
  const [result, summary, precision] = await Promise.all([
    queryList(PurchaseBill, filter, { sortBy, page: query.page, limit: query.limit, autopopulate: true }, options.all),
    summarizePurchaseList(PurchaseBill, filter, {
      unpaid: countWhen(open),
      overdue: countWhen(overdue),
      remainingPayable: { $sum: { $cond: [open, '$remainingAmount', 0] } },
    }),
    options.precision === undefined ? getDecimalPrecision(site) : options.precision,
  ]);
  const links = await linksOf(result.results, site);
  result.results = result.results.map((doc) => ({ ...baseView(doc, now), ...links.get(String(doc._id)) }));
  return {
    period: resolvePeriod(query),
    ...result,
    precision,
    summary: { ...summary, remainingPayable: roundMoney(summary.remainingPayable, precision) },
  };
};

/** Change only the classification tags of a bill, without repricing or reposting its journal. */
const updatePurchaseBillTags = async (billId, tags, site, userId) => {
  await assertTagsBelongToSite(tags, site);
  const bill = await getPurchaseBillById(billId, site);
  if (bill.type === BILL_TYPE.EXPENSE || bill.kind === BILL_KIND.RETENTION_RELEASE) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tag hanya bisa diubah pada faktur vendor');
  }
  if (bill.status === BILL_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tag faktur yang dibatalkan tidak bisa diubah');
  }
  const updated = await PurchaseBill.findOneAndUpdate(
    {
      _id: billId,
      site,
      status: { $ne: BILL_STATUS.VOID },
      type: { $ne: BILL_TYPE.EXPENSE },
      kind: { $ne: BILL_KIND.RETENTION_RELEASE },
    },
    { $set: { tags, updatedBy: userId } },
    { new: true, runValidators: true }
  );
  if (!updated) throw new ApiError(httpStatus.CONFLICT, 'Status faktur berubah; muat ulang lalu coba lagi');
  logger.info('Tag faktur vendor diubah', { id: billId, by: userId, tagCount: tags.length });
  return updated;
};

/** Update a draft bill: the held quantities are released and held again with the new lines. */
const updatePurchaseBill = async (billId, data, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    await assertTagsBelongToSite(data.tags, site, session);
    const bill = await getPurchaseBillById(billId, site, { session });
    common.assertStatus(bill, BILL_EDITABLE_STATUSES, 'Hanya faktur draf yang bisa diubah');
    const nextIdentity = {
      _id: bill._id,
      site,
      vendor: bill.vendor,
      type: bill.type,
      kind: bill.kind,
      vendorInvoiceNumber: data.vendorInvoiceNumber ?? bill.vendorInvoiceNumber,
    };
    if (invoiceIdentityChanged(bill, nextIdentity)) await assertUniqueVendorInvoice(nextIdentity, session);
    const current = bill.items.map((i) => i.toObject());
    const request = data.items
      ? data.items
      : current.map((i) => ({
          goodsReceipt: i.goodsReceipt,
          goodsReceiptItem: i.goodsReceiptItem,
          purchaseOrder: i.goodsReceipt ? undefined : i.purchaseOrder,
          purchaseOrderItem: i.goodsReceipt ? undefined : i.purchaseOrderItem,
          product: idOf(i.product),
          account: i.account,
          description: i.description,
          unit: idOf(i.unit),
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          tax: idOf(i.tax),
          taxes: (i.taxes || []).map(idOf),
          taxDetails: i.taxDetails || [],
        }));
    const docs = await loadDocuments([...current, ...request], site, session);
    holdBilled(current, docs, -1);
    const lines = buildLines(bill.source, request, docs);
    await assertNoPendingPriceChange(
      lines.map((line) => line.purchaseOrder),
      site,
      session
    );
    await assertLineAccounts(lines, site);
    await common.assertItemReferences(lines, site);
    const vendor = await Contact.findOne({ _id: idOf(bill.vendor), site }).session(session);
    if (lines.some((l) => l.purchaseOrder && key(docs.orders.get(key(l.purchaseOrder)).vendor) !== key(vendor._id))) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Vendor faktur tidak bisa diganti');
    }
    const vendorInvoiceTotal = data.vendorInvoiceTotal !== undefined ? data.vendorInvoiceTotal : bill.vendorInvoiceTotal;
    const merged = {
      transactionDate: data.transactionDate || bill.transactionDate,
      vendorInvoiceTotal,
      dueDate: data.dueDate || (data.transactionDate || data.items ? undefined : bill.dueDate),
      paymentTerm: data.paymentTerm !== undefined ? data.paymentTerm : idOf(bill.paymentTerm),
      isPriceIncludeTax: data.isPriceIncludeTax ?? bill.isPriceIncludeTax,
      discountType: data.discountType !== undefined ? data.discountType : bill.discountType,
      discountValue: data.discountValue !== undefined ? data.discountValue : bill.discountValue,
      withholdingType: data.withholdingType !== undefined ? data.withholdingType : bill.withholdingType,
      withholdingValue: data.withholdingValue !== undefined ? data.withholdingValue : bill.withholdingValue,
    };
    const priced = await priceBill({ ...merged, currentBillId: bill._id, session }, lines, docs, vendor, site);
    holdBilled(lines, docs, 1);
    assertOrderInvoiceTotal(
      lines,
      priced.grossTotal ?? priced.total,
      merged.vendorInvoiceTotal,
      await common.getPrecision(site)
    );
    const withholding = await resolveWithholdingAccount(data, bill, site);
    await saveDocuments(docs, session);
    Object.assign(bill, {
      transactionDate: merged.transactionDate,
      vendorInvoiceNumber: data.vendorInvoiceNumber ?? bill.vendorInvoiceNumber,
      vendorInvoiceTotal: merged.vendorInvoiceTotal,
      taxInvoiceNumber: data.taxInvoiceNumber ?? bill.taxInvoiceNumber,
      tags: data.tags ?? bill.tags,
      memo: data.memo ?? bill.memo,
      ...priced,
      ...withholding,
      updatedBy: userId,
    });
    await bill.save({ session });
    await session.commitTransaction();
    return bill;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** Verify a draft bill (see `verifyInSession`). */
const verifyPurchaseBill = async (billId, options, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const bill = await getPurchaseBillById(billId, site, { session });
    await verifyInSession(bill, options, site, actor, session);
    await session.commitTransaction();
    return bill;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Reclassify the inventory-side price variance of a posted, single-line stocked bill without changing its payment.
 * The original journal must still contain exactly the variance this service would have posted to inventory.
 */
const reclassifyInventoryPriceVariance = async (billId, site, actor) => {
  const session = await mongoose.startSession();
  let bill;
  let created = false;
  let varianceAmount = 0;
  try {
    await session.withTransaction(async () => {
      bill = await getPurchaseBillById(billId, site, { session });
      if (bill.status === BILL_STATUS.VOID) {
        throw new ApiError(httpStatus.CONFLICT, 'Faktur yang dibatalkan tidak bisa direklasifikasi');
      }
      if (bill.inventoryVarianceReclassificationJournal) return;
      if (![BILL_STATUS.VERIFIED, BILL_STATUS.PARTIAL_PAID, BILL_STATUS.PAID].includes(bill.status)) {
        throw new ApiError(httpStatus.CONFLICT, 'Hanya faktur yang sudah terposting yang bisa direklasifikasi');
      }
      if (bill.kind !== BILL_KIND.BILL || bill.items.length !== 1 || bill.returnedAmount > 0) {
        throw new ApiError(
          httpStatus.CONFLICT,
          'Reklasifikasi otomatis hanya berlaku untuk faktur satu baris stok tanpa retur'
        );
      }

      const [itemAccount] = await resolveItemAccounts(bill.items, site, session);
      const item = bill.items[0];
      const journalItem = {
        amount: item.amount,
        discountAmount: item.discountAmount,
        freightAmount: item.freightAmount || 0,
        capitalizeDiscount: !!(itemAccount.isInventory || itemAccount.capitalizeDiscount),
        isInventory: itemAccount.isInventory,
        accrualCleared: item.accrualCleared,
      };
      const variance = inventoryPriceVarianceOf(journalItem);
      if (!itemAccount.isInventory || variance === 0 || Number(item.returnedQty || 0) !== 0) {
        throw new ApiError(httpStatus.CONFLICT, 'Faktur ini tidak memiliki selisih harga stok yang bisa direklasifikasi');
      }
      varianceAmount = variance;

      const originalJournal = await JournalTransaction.findOne({
        _id: bill.journalTransaction,
        site,
        sourceType: JOURNAL_SOURCE.BILL,
        sourceId: bill._id,
        status: 'ACTIVE',
      })
        .setOptions({ autopopulate: false })
        .session(session);
      if (!originalJournal) {
        throw new ApiError(httpStatus.CONFLICT, 'Jurnal verifikasi faktur tidak aktif atau tidak ditemukan');
      }

      const originalLines = await JournalTransactionDetail.find({
        _id: { $in: originalJournal.transactionDetail },
        site,
        deleted: false,
      })
        .setOptions({ autopopulate: false })
        .select('account debit credit')
        .session(session)
        .lean();
      const postedInventoryVariance = round(
        originalLines
          .filter((line) => String(line.account) === String(itemAccount.expenseAccount))
          .reduce((sum, line) => sum + Number(line.debit || 0) - Number(line.credit || 0), 0),
        2
      );
      if (postedInventoryVariance !== variance) {
        throw new ApiError(
          httpStatus.CONFLICT,
          'Nilai jurnal Persediaan tidak sama dengan selisih faktur yang dihitung; koreksi otomatis dibatalkan'
        );
      }

      const existingJournal = await JournalTransaction.findOne({
        site,
        sourceType: JOURNAL_SOURCE.BILL_VARIANCE_RECLASSIFICATION,
        sourceId: bill._id,
      })
        .setOptions({ autopopulate: false })
        .session(session);
      if (existingJournal) {
        if (existingJournal.status !== 'ACTIVE') {
          throw new ApiError(httpStatus.CONFLICT, 'Jurnal reklasifikasi faktur sudah dibatalkan');
        }
        bill.inventoryVarianceReclassificationJournal = existingJournal._id;
        bill.updatedBy = actor.id || actor._id;
        await bill.save({ session });
        return;
      }

      const adjustmentAccount = await common.getMappedAccount(site, 'purchase_inventory_adjustment');
      if (String(adjustmentAccount) === String(itemAccount.expenseAccount)) {
        throw new ApiError(httpStatus.CONFLICT, 'Akun penyesuaian harga harus berbeda dari akun Persediaan');
      }
      const correctionDate = moment().tz('Asia/Jakarta').startOf('day').toDate();
      await common.assertPeriodOpen(correctionDate, site);
      const description = `Reklasifikasi selisih harga faktur ${bill.transactionNumber}`;
      const transactionDetail = buildInventoryVarianceReclassificationLines({
        inventoryAccount: itemAccount.expenseAccount,
        adjustmentAccount,
        variance,
        description,
      });
      const journal = await journalService.createJournalTransaction(
        {
          site,
          transactionDate: correctionDate,
          notes: description,
          transactionDetail,
          sourceType: JOURNAL_SOURCE.BILL_VARIANCE_RECLASSIFICATION,
          sourceId: bill._id,
          tags: bill.tags,
        },
        session,
        actor.id || actor._id
      );
      bill.inventoryVarianceReclassificationJournal = journal._id;
      bill.updatedBy = actor.id || actor._id;
      await bill.save({ session });
      created = true;
    });
    if (created) {
      logger.info('Selisih harga faktur direklasifikasi dari Persediaan', {
        billId: String(bill._id),
        transactionNumber: bill.transactionNumber,
        amount: Math.abs(varianceAmount),
        actorId: String(actor.id || actor._id),
      });
    }
    return bill;
  } finally {
    await session.endSession();
  }
};

/**
 * Void a bill that nothing has paid, returned or credited (the down payments it used are given back): the journal
 * is reversed and the billed quantities go back to the receipts and orders.
 */
const voidPurchaseBill = async (billId, reason, site, userId) => {
  // eslint-disable-next-line global-require
  const { PurchasePaymentRequest } = require('../purchasePayment/paymentRequest.model');
  // eslint-disable-next-line global-require
  const { PAYMENT_REQUEST_OPEN_STATUSES } = require('../purchasePayment/paymentRequest.constant');
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const bill = await getPurchaseBillById(billId, site, { session });
    common.assertStatus(
      bill,
      [BILL_STATUS.DRAFT, BILL_STATUS.VERIFIED, BILL_STATUS.PARTIAL_PAID, BILL_STATUS.PAID],
      'Faktur sudah dibatalkan'
    );
    if (bill.paidAmount > 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Faktur sudah dibayar. Batalkan payment voucher terlebih dahulu');
    }
    if (bill.returnedAmount > 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Faktur sudah diretur. Batalkan retur terlebih dahulu');
    }
    const { PurchaseReturn } = mongoose.models;
    if (PurchaseReturn && (await PurchaseReturn.exists({ site, bill: bill._id, status: { $ne: 'VOID' } }))) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Faktur sudah punya retur. Batalkan retur itu terlebih dahulu');
    }
    const open = await PurchasePaymentRequest.findOne({
      site,
      'items.bill': bill._id,
      status: { $in: PAYMENT_REQUEST_OPEN_STATUSES },
    }).session(session);
    if (open) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Faktur masih dipakai payment request ${open.transactionNumber}. Batalkan payment request itu terlebih dahulu`
      );
    }
    if (bill.creditApplications.some((a) => !a.voided && a.source !== 'ADVANCE')) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Faktur sudah dialokasi kredit retur. Batalkan alokasi itu terlebih dahulu'
      );
    }

    const wasVerified = bill.status !== BILL_STATUS.DRAFT;
    if (wasVerified) {
      await common.assertPeriodOpen(bill.transactionDate, site);
      // eslint-disable-next-line no-restricted-syntax
      for (const application of bill.creditApplications.filter((a) => !a.voided)) {
        // eslint-disable-next-line no-await-in-loop
        await credit.unapplyInSession(bill, application, site, userId, session);
      }
      if (bill.inventoryVarianceReclassificationJournal) {
        await journalService.voidJournalTransaction(bill.inventoryVarianceReclassificationJournal, userId, {
          session,
          bypassSourceBlock: true,
        });
      }
      await journalService.voidJournalTransaction(bill.journalTransaction, userId, { session, bypassSourceBlock: true });
    }
    const docs = await loadDocuments(bill.items, site, session);
    if (
      bill.freightSeparate &&
      bill.items.some((line) => {
        const order = docs.orders.get(key(line.purchaseOrder));
        const item = order && order.items.id(line.purchaseOrderItem);
        return item && Number(item.priceRevision || 0) !== Number(line.priceRevision || 0);
      })
    )
      throw new ApiError(
        httpStatus.CONFLICT,
        'Faktur memakai revisi harga lama; koreksi lintas revisi memerlukan keputusan basis harga pengganti'
      );
    holdBilled(bill.items, docs, -1);
    if (wasVerified) {
      restoreAccrual(bill.items, docs);
      (bill.shippingAllocations || []).forEach((allocation) => {
        const item = docs.orders.get(key(allocation.poId)).items.id(allocation.itemId);
        if (item.freightBilledAmount !== undefined)
          item.freightBilledAmount = Math.max(0, round(item.freightBilledAmount - allocation.amount, 2));
      });
      (bill.shippingClearings || []).forEach((clearing) => {
        const item = docs.orders.get(key(clearing.poId)).items.id(clearing.itemId);
        item.accrualClearedAmount = Math.max(0, round(item.accrualClearedAmount - clearing.amount, 2));
      });
    }
    if (wasVerified) {
      const entries = bill.items
        .filter((line) => line.purchaseOrderItem)
        .map((line) => {
          const order = docs.orders.get(key(line.purchaseOrder));
          const item = order && order.items.id(line.purchaseOrderItem);
          const reopenedQty = item && Number(line.accrualCleared || 0) > 0 ? Number(line.quantity) : 0;
          const clearedQty = item ? Number(item.clearedQty || 0) : 0;
          const receiptItem = line.goodsReceipt
            ? docs.receipts.get(key(line.goodsReceipt)).items.id(line.goodsReceiptItem)
            : null;
          const shareOf = (quantity) =>
            goodsValueOf(item, quantity, receiptItem?.capitalizeDiscount === true) +
            (bill.freightSeparate ? 0 : proportionalAmount(item.freightAmount || 0, item.quantity, quantity));
          let newAccrual = item && reopenedQty > 0 ? round(shareOf(clearedQty + reopenedQty) - shareOf(clearedQty), 2) : 0;
          if (bill.freightSeparate) newAccrual = Number(line.accrualCleared || 0);
          return {
            item,
            qty: reopenedQty,
            // Reopen only the accrual the cancelled invoice had cleared, repriced at the current PO value.
            amount: round(newAccrual - Number(line.accrualCleared || 0), 2),
            order,
          };
        })
        .filter((entry) => entry.item && entry.order && entry.qty > 0 && entry.amount !== 0);
      if (entries.length > 0) {
        const orders = [...new Map(entries.map((entry) => [String(entry.order._id), entry.order])).values()];
        // A bill can cover several orders. Each adjustment journal remains linked to the order it adjusts.
        // eslint-disable-next-line no-restricted-syntax
        for (const order of orders) {
          const orderEntries = entries.filter((entry) => String(entry.order._id) === String(order._id));
          // eslint-disable-next-line no-await-in-loop
          await postPriceAdjustmentEntries({
            entries: orderEntries,
            order,
            site,
            actor: userId,
            session,
            sourceId: bill._id,
            notes: `Faktur ${bill.transactionNumber} dibatalkan; qty mengikuti harga ${order.transactionNumber} terbaru`,
          });
        }
      }
    }
    // a faktur DP takes its DP back off Uang Muka Pembelian (refused once receipts moved it to the cost)
    if (wasVerified) addAdvancePosted(bill.items, docs, -1);
    if (wasVerified) syncFullyPrepaidNoReceipt(bill.items, docs, -1);
    if (wasVerified) addRetentionHeld(bill, docs, -1, await common.getPrecision(site));
    // a release document gives its retention back to the order (held again)
    if (wasVerified && bill.kind === BILL_KIND.RETENTION_RELEASE) {
      // eslint-disable-next-line global-require
      await require('./purchaseBill.release').takeBackRelease(bill, site, session);
    }
    await saveDocuments(docs, session);

    bill.status = BILL_STATUS.VOID;
    bill.voidReason = reason;
    bill.remainingAmount = 0;
    bill.updatedBy = userId;
    await bill.save({ session });
    await orderService.refreshOrderStatus(bill.purchaseOrders, site, session);

    await session.commitTransaction();
    logger.info('Faktur vendor dibatalkan', { id: bill.id, by: userId });
    return bill;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Add uploaded files of one kind to a bill that is not void. A vendor invoice or tax invoice replaces the active
 * file of that kind; other attachments are added.
 */
const addPurchaseBillAttachments = async (billId, files, kind, site) => {
  const doc = await getPurchaseBillById(billId, site);
  if (doc.status === BILL_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Lampiran tidak bisa ditambahkan pada faktur yang dibatalkan');
  }
  if (!files || files.length === 0) throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ada file yang diunggah');
  const error = attachmentKindError(kind, files.length);
  if (error) throw new ApiError(httpStatus.BAD_REQUEST, error);
  const medias = await MediasModule.service.uploadFiles(files, site);
  // two uploads to one bill at the same time (invoice and tax invoice) must both stay: the bill is read again and the
  // change made on what the other request saved
  const { next } = await retryOnVersionConflict(async () => {
    const fresh = await getPurchaseBillById(billId, site);
    const added = addKindedAttachments(
      { attachments: fresh.attachments, attachmentKinds: fresh.attachmentKinds },
      medias.map((m) => m._id),
      kind
    );
    fresh.attachments = added.attachments;
    fresh.attachmentKinds = added.attachmentKinds;
    await fresh.save();
    return { next: added };
  });
  logger.info('Lampiran faktur vendor ditambahkan', { id: doc.id, kind, files: medias.length, replaced: next.replaced });
  return getPurchaseBillById(billId, site);
};

module.exports = {
  toView,
  paymentRequestRefsOf,
  getPurchaseBillById,
  createPurchaseBill,
  previewPurchaseBill,
  getBillableSources,
  getPurchaseBills,
  updatePurchaseBill,
  updatePurchaseBillTags,
  verifyPurchaseBill,
  reclassifyInventoryPriceVariance,
  verifyInSession,
  voidPurchaseBill,
  addPurchaseBillAttachments,
};
