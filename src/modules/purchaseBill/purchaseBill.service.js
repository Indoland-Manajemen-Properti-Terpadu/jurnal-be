const httpStatus = require('http-status');
const mongoose = require('mongoose');
const moment = require('moment-timezone');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');
const { PurchaseBill } = require('./purchaseBill.model');
const {
  BILL_STATUS,
  BILL_EDITABLE_STATUSES,
  BILL_PAYABLE_STATUSES,
  PRICE_TOLERANCE_PERCENT,
  VARIANCE_TYPE,
} = require('./purchaseBill.constant');
const { buildBillJournalLines } = require('./purchaseBill.journal');
const { findTotalVariance } = require('./purchaseBill.calc');
const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { PO_BILLABLE_STATUSES } = require('../purchaseOrder/purchaseOrder.constant');
const { Contact } = require('../contact/contact.model');
const { PaymentTerm } = require('../paymentTerm/paymentTerm.model');
const { AMOUNT_TYPE, proportionalAmount } = require('../purchase/purchase.calc');
const { JOURNAL_SOURCE } = require('../purchase/purchase.constant');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const { resolveItemAccounts } = require('../purchase/purchaseAccounts');
const journalService = require('../journal/journal.service');
const { assertDifferentUser } = require('../purchase/purchaseApproval.common');
const common = require('../purchase/purchase.common');

const SORTABLE = ['transactionDate', 'dueDate', 'createdAt', 'transactionNumber', 'finalAmount'];
// quantities may have decimals; compare them with a tolerance
const QTY_PRECISION = 4;
// payments that still hold a bill (a bill with one of them cannot be voided)
const OPEN_PAYMENT_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED'];

const idOf = (value) => (value && value._id ? value._id : value) || null;

const getPurchaseBillById = async (billId, site, { session } = {}) => {
  const doc = await PurchaseBill.findOne({ _id: billId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Tagihan vendor tidak ditemukan');
  return doc;
};

/**
 * Lines of a bill from the PO. Without `requested` every item received and not yet billed is billed.
 * A line takes the PO price and tax unless the request gives its own.
 */
const buildLines = (po, requested) => {
  const toLine = (poItem, extra) => ({
    purchaseOrderItem: poItem._id,
    product: idOf(poItem.product),
    description: poItem.description,
    unit: idOf(poItem.unit),
    ...extra,
  });

  if (!requested) {
    const lines = po.items
      .map((poItem) => ({ poItem, qty: round(poItem.receivedQty - poItem.billedQty, QTY_PRECISION) }))
      .filter(({ qty }) => qty > 0)
      .map(({ poItem, qty }) =>
        toLine(poItem, {
          quantity: qty,
          unitPrice: poItem.unitPrice,
          tax: idOf(poItem.tax),
          isTaxCreditable: poItem.isTaxCreditable,
        })
      );
    if (lines.length === 0)
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ada barang yang sudah diterima dan belum ditagih');
    return lines;
  }

  const seen = new Set();
  return requested.map((line) => {
    const poItem = po.items.id(line.purchaseOrderItem);
    if (!poItem) throw new ApiError(httpStatus.BAD_REQUEST, 'Item tidak ada di PO');
    if (seen.has(String(poItem._id))) throw new ApiError(httpStatus.BAD_REQUEST, 'Item PO tidak boleh dobel');
    seen.add(String(poItem._id));
    return toLine(poItem, {
      quantity: line.quantity,
      unitPrice: line.unitPrice ?? poItem.unitPrice,
      tax: line.tax === undefined ? idOf(poItem.tax) : line.tax || null,
      isTaxCreditable: line.isTaxCreditable ?? poItem.isTaxCreditable,
    });
  });
};

/** Hold the billed quantities on the PO: a line cannot bill more than was received and not yet billed. */
const reserveBilling = (po, lines) => {
  lines.forEach((line) => {
    const poItem = po.items.id(line.purchaseOrderItem);
    const available = round(poItem.receivedQty - poItem.billedQty, QTY_PRECISION);
    if (round(line.quantity, QTY_PRECISION) > available) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Jumlah tagihan melebihi barang yang sudah diterima dan belum ditagih (tersedia ${available}) untuk item ${
          poItem.description || poItem._id
        }`
      );
    }
    poItem.billedQty = round(poItem.billedQty + line.quantity, QTY_PRECISION);
  });
};

/** Give the billed quantities of a bill back to the PO. */
const releaseBilling = (po, billItems) => {
  billItems.forEach((line) => {
    const poItem = po.items.id(line.purchaseOrderItem);
    if (poItem) poItem.billedQty = Math.max(0, round(poItem.billedQty - line.quantity, QTY_PRECISION));
  });
};

/** Lines whose price differs from the PO price by more than the tolerance. */
const findVariances = (po, items) =>
  items
    .filter((line) => {
      const expected = po.items.id(line.purchaseOrderItem).unitPrice;
      const diff = Math.abs(line.unitPrice - expected);
      return expected === 0 ? diff > 0 : (diff / expected) * 100 > PRICE_TOLERANCE_PERCENT;
    })
    .map((line) => ({
      type: VARIANCE_TYPE.PRICE,
      purchaseOrderItem: line.purchaseOrderItem,
      expected: po.items.id(line.purchaseOrderItem).unitPrice,
      actual: line.unitPrice,
    }));

/**
 * Discount or withholding of a bill: the requested one, else the PO's. A percentage of the PO applies as it is;
 * a nominal amount of the PO is shared by the part of the PO subtotal that this bill covers.
 */
const adjustmentOf = (explicit, type, value, po, billSubtotal) => {
  if (explicit.type !== undefined || explicit.value !== undefined) {
    return { type: explicit.type ?? null, value: explicit.value ?? 0 };
  }
  if (!po[type]) return { type: null, value: 0 };
  if (po[type] === AMOUNT_TYPE.NOMINAL && po.subtotal > 0) {
    return { type: AMOUNT_TYPE.NOMINAL, value: round((po[value] * billSubtotal) / po.subtotal, 2) };
  }
  return { type: po[type], value: po[value] };
};

/**
 * Price a bill: items with `amount` and `taxAmount`, the totals and the discount and withholding that were used.
 * @param {Object} params - `{ po, lines, isPriceIncludeTax, discount: {type, value}, withholding: {type, value} }`;
 *   discount and withholding left out follow the PO
 */
const priceBill = async ({ po, lines, isPriceIncludeTax, discount = {}, withholding = {} }, site) => {
  const base = { items: lines, isPriceIncludeTax };
  // the subtotal is needed first to share a nominal discount of the PO
  const { subtotal } = await common.priceDocument(base, site);
  const d = adjustmentOf(discount, 'discountType', 'discountValue', po, subtotal);
  const w = adjustmentOf(withholding, 'withholdingType', 'withholdingValue', po, subtotal);
  const priced = await common.priceDocument(
    { ...base, discountType: d.type, discountValue: d.value, withholdingType: w.type, withholdingValue: w.value },
    site
  );
  return {
    ...priced,
    isPriceIncludeTax,
    discountType: d.type,
    discountValue: d.value,
    withholdingType: w.type,
    withholdingValue: w.value,
    remainingAmount: priced.finalAmount,
  };
};

/** Due date: the one given, else from the payment term, else the PO's term, else the vendor's days. */
const resolveDueDate = async ({ dueDate, paymentTerm, transactionDate }, po, vendor) => {
  if (dueDate) return { dueDate, paymentTerm: paymentTerm || null };
  const termId = paymentTerm || idOf(po.paymentTerm);
  if (termId) {
    const term = await PaymentTerm.findById(termId);
    if (term && term.name !== 'Custom') {
      return { dueDate: moment(transactionDate).add(term.days, 'days').toDate(), paymentTerm: term._id };
    }
  }
  const days = (vendor.mappingAccount && vendor.mappingAccount.defaultPaymentTerm) || 0;
  return { dueDate: moment(transactionDate).add(days, 'days').toDate(), paymentTerm: termId || null };
};

/**
 * Withholding account and code of a bill: the requested one, else the one of `fallback` (the PO when the bill is
 * made, the bill itself when it is updated). Checks that the account belongs to the site.
 */
const resolveWithholdingAccount = async (data, fallback, site) => {
  const account =
    data.withholdingAccount !== undefined ? data.withholdingAccount || null : idOf(fallback.withholdingAccount);
  if (account) await common.assertAccountInSite(account, site);
  return { account, taxCode: data.withholdingTaxCode ?? fallback.withholdingTaxCode ?? '' };
};

/**
 * Clear the unbilled payable of the PO items that a verified bill covers, in proportion to the quantity and on
 * the running total (so bills in parts clear exactly what the receipts accrued). Updates the PO items.
 * @returns {Array<number>} amount cleared per bill item
 */
const clearAccrual = (po, billItems) =>
  billItems.map((line) => {
    const poItem = po.items.id(line.purchaseOrderItem);
    const clearedQty = round(poItem.clearedQty + line.quantity, QTY_PRECISION);
    const share = proportionalAmount(poItem.amount, poItem.quantity, clearedQty);
    const cleared = Math.max(0, round(Math.min(poItem.accruedAmount, share) - poItem.accrualClearedAmount, 2));
    poItem.clearedQty = clearedQty;
    poItem.accrualClearedAmount = round(poItem.accrualClearedAmount + cleared, 2);
    return cleared;
  });

/** Take back the accrual that a verified bill cleared (when the bill is voided). */
const restoreAccrual = (po, billItems) => {
  billItems.forEach((line) => {
    const poItem = po.items.id(line.purchaseOrderItem);
    if (!poItem) return;
    poItem.clearedQty = Math.max(0, round(poItem.clearedQty - line.quantity, QTY_PRECISION));
    poItem.accrualClearedAmount = Math.max(0, round(poItem.accrualClearedAmount - (line.accrualCleared || 0), 2));
  });
};

const getPoForBilling = async (purchaseOrder, site, session) => {
  const po = await PurchaseOrder.findOne({ _id: purchaseOrder, site }).session(session);
  if (!po) throw new ApiError(httpStatus.NOT_FOUND, 'Purchase order tidak ditemukan');
  common.assertStatus(
    po,
    PO_BILLABLE_STATUSES,
    'Tagihan hanya bisa dibuat untuk PO yang sudah disetujui dan belum dibatalkan'
  );
  return po;
};

/**
 * Create a bill (DRAFT) from a PO. The billed quantities are held on the PO in the same transaction.
 * @param {Object} data - validated body
 * @param {string} site
 * @param {string} userId
 * @returns {Promise<PurchaseBill>}
 */
const createPurchaseBill = async (data, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const po = await getPoForBilling(data.purchaseOrder, site, session);
    const vendor = await Contact.findOne({ _id: idOf(po.vendor), site }).session(session);
    const lines = buildLines(po, data.items);
    reserveBilling(po, lines);

    const priced = await priceBill(
      {
        po,
        lines,
        isPriceIncludeTax: data.isPriceIncludeTax ?? po.isPriceIncludeTax,
        discount: { type: data.discountType, value: data.discountValue },
        withholding: { type: data.withholdingType, value: data.withholdingValue },
      },
      site
    );
    const due = await resolveDueDate(data, po, vendor);
    const withholdingAccount = await resolveWithholdingAccount(data, po, site);
    await po.save({ session });

    const transactionNumber = await generatePurchaseNumber(site, 'bill', { session });
    const [bill] = await PurchaseBill.create(
      [
        {
          site,
          transactionNumber,
          transactionDate: data.transactionDate,
          vendorInvoiceNumber: data.vendorInvoiceNumber,
          vendor: vendor._id,
          purchaseOrder: po._id,
          ...due,
          ...priced,
          withholdingAccount: withholdingAccount.account,
          withholdingTaxCode: withholdingAccount.taxCode,
          vendorInvoiceTotal: data.vendorInvoiceTotal ?? null,
          variances: [...findVariances(po, priced.items), ...findTotalVariance(priced.total, data.vendorInvoiceTotal)],
          tags: data.tags,
          memo: data.memo,
          status: BILL_STATUS.DRAFT,
          createdBy: userId,
          updatedBy: userId,
        },
      ],
      { session }
    );

    await session.commitTransaction();
    logger.info('Tagihan vendor dibuat', { id: bill.id, transactionNumber, purchaseOrder: po.id });
    return bill;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * List bills with filters and pagination. `overdue` lists the unpaid bills that are past their due date.
 */
const getPurchaseBills = async (site, query = {}) => {
  const filter = { site };
  if (query.status) filter.status = query.status;
  if (query.vendor) filter.vendor = query.vendor;
  if (query.purchaseOrder) filter.purchaseOrder = query.purchaseOrder;
  if (query.search) {
    filter.$or = [common.numberSearch(query.search), common.numberSearch(query.search, 'vendorInvoiceNumber')];
  }
  if (query.overdue) {
    filter.status = { $in: BILL_PAYABLE_STATUSES };
    filter.dueDate = { $lt: new Date() };
  }
  if (query.startDate || query.endDate) {
    filter.transactionDate = {};
    if (query.startDate) filter.transactionDate.$gte = new Date(query.startDate);
    if (query.endDate) filter.transactionDate.$lte = new Date(query.endDate);
  }
  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const sortBy = `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`;
  return PurchaseBill.paginate(filter, { sortBy, page: query.page, limit: query.limit, autopopulate: true });
};

/**
 * Update a draft bill. The quantities held on the PO are released and held again with the new lines.
 */
const updatePurchaseBill = async (billId, data, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const bill = await getPurchaseBillById(billId, site, { session });
    common.assertStatus(bill, BILL_EDITABLE_STATUSES, 'Hanya tagihan berstatus draft yang bisa diubah');
    const po = await getPoForBilling(bill.purchaseOrder, site, session);
    const vendor = await Contact.findOne({ _id: idOf(bill.vendor), site }).session(session);

    releaseBilling(po, bill.items);
    const lines = data.items
      ? buildLines(po, data.items)
      : bill.items.map((i) => ({
          purchaseOrderItem: i.purchaseOrderItem,
          product: idOf(i.product),
          description: i.description,
          unit: idOf(i.unit),
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          tax: idOf(i.tax),
          isTaxCreditable: i.isTaxCreditable,
        }));
    reserveBilling(po, lines);

    const keep = (type, value) => ({ type: bill[type], value: bill[value] });
    const priced = await priceBill(
      {
        po,
        lines,
        isPriceIncludeTax: data.isPriceIncludeTax ?? bill.isPriceIncludeTax,
        discount:
          data.discountType !== undefined || data.discountValue !== undefined
            ? { type: data.discountType ?? bill.discountType, value: data.discountValue ?? bill.discountValue }
            : keep('discountType', 'discountValue'),
        withholding:
          data.withholdingType !== undefined || data.withholdingValue !== undefined
            ? { type: data.withholdingType ?? bill.withholdingType, value: data.withholdingValue ?? bill.withholdingValue }
            : keep('withholdingType', 'withholdingValue'),
      },
      site
    );

    const transactionDate = data.transactionDate || bill.transactionDate;
    const dueChanged = data.dueDate || data.paymentTerm !== undefined || data.transactionDate;
    const due = dueChanged
      ? await resolveDueDate({ ...data, transactionDate }, po, vendor)
      : { dueDate: bill.dueDate, paymentTerm: idOf(bill.paymentTerm) };

    const withholdingAccount = await resolveWithholdingAccount(data, bill, site);
    const vendorInvoiceTotal = data.vendorInvoiceTotal !== undefined ? data.vendorInvoiceTotal : bill.vendorInvoiceTotal;
    await po.save({ session });
    Object.assign(bill, {
      withholdingAccount: withholdingAccount.account,
      withholdingTaxCode: withholdingAccount.taxCode,
      transactionDate,
      vendorInvoiceNumber: data.vendorInvoiceNumber ?? bill.vendorInvoiceNumber,
      tags: data.tags ?? bill.tags,
      memo: data.memo ?? bill.memo,
      ...due,
      ...priced,
      vendorInvoiceTotal,
      variances: [...findVariances(po, priced.items), ...findTotalVariance(priced.total, vendorInvoiceTotal)],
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

/**
 * Accounts of the journal of a bill. Items follow the same rule as the receipt (`resolveItemAccounts`).
 * Payable: the vendor's AP account, else `accounts_payable`. Withholding: the account chosen on the bill, else
 * `purchase_withholding_payable`. The discount account and the unbilled payable are only looked up when used.
 */
const resolveBillAccounts = async (bill, vendor, { itemAccounts, expensedDiscount, accrued }, site) => ({
  items: itemAccounts,
  payable:
    idOf(vendor.mappingAccount && vendor.mappingAccount.apAccount) ||
    (await common.getMappedAccount(site, 'accounts_payable')),
  discount: expensedDiscount > 0 ? await common.getMappedAccount(site, 'purchase_discount') : null,
  withholding:
    bill.withholdingAmount > 0
      ? idOf(bill.withholdingAccount) || (await common.getMappedAccount(site, 'purchase_withholding_payable'))
      : null,
  accrual: accrued ? await common.getMappedAccount(site, 'purchase_unbilled_payable') : null,
});

/**
 * AP verifies a draft bill: the journal is posted (expense and input VAT debited, accounts payable credited)
 * and the bill becomes VERIFIED, ready to be paid. A bill whose price differs from the PO needs
 * `acknowledgeVariance`.
 * @param {string} billId
 * @param {Object} options - `{ acknowledgeVariance }`
 * @param {string} site
 * @param {Object} actor - `req.user`
 * @returns {Promise<PurchaseBill>}
 */
const verifyPurchaseBill = async (billId, { acknowledgeVariance = false } = {}, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const bill = await getPurchaseBillById(billId, site, { session });
    common.assertStatus(bill, BILL_EDITABLE_STATUSES, 'Hanya tagihan berstatus draft yang bisa diverifikasi');
    assertDifferentUser(
      bill.createdBy,
      actor,
      'Tagihan harus diverifikasi oleh orang yang berbeda dari pembuatnya',
      await common.getSegregationOfDuties(site)
    );
    if (bill.variances.length > 0 && !acknowledgeVariance) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Harga tagihan berbeda dari PO pada ${bill.variances.length} item. Konfirmasi selisih (acknowledgeVariance) untuk melanjutkan`,
        bill.variances
      );
    }
    await common.assertPeriodOpen(bill.transactionDate, site);

    const vendor = await Contact.findOne({ _id: idOf(bill.vendor), site }).session(session);
    const po = await getPoForBilling(bill.purchaseOrder, site, session);
    const cleared = clearAccrual(po, bill.items);
    cleared.forEach((amount, index) => {
      bill.items[index].accrualCleared = amount;
    });

    // a stocked item takes its share of the discount into its cost; the others show it on the discount account
    const itemAccounts = await resolveItemAccounts(bill.items, site, session);
    const expensedDiscount = round(
      bill.items.reduce((sum, item, index) => sum + (itemAccounts[index].isInventory ? 0 : item.discountAmount), 0),
      2
    );
    const accounts = await resolveBillAccounts(
      bill,
      vendor,
      { itemAccounts, expensedDiscount, accrued: cleared.some((amount) => amount > 0) },
      site
    );
    const description = `Tagihan pembelian ${bill.transactionNumber}${
      bill.vendorInvoiceNumber ? ` (${bill.vendorInvoiceNumber})` : ''
    }`;
    let transactionDetail;
    try {
      transactionDetail = buildBillJournalLines({
        items: bill.items.map((item, index) => ({
          expenseAccount: accounts.items[index].expenseAccount,
          taxAccount: accounts.items[index].taxAccount,
          amount: item.amount,
          discountAmount: item.discountAmount,
          taxAmount: item.taxAmount,
          capitalizeDiscount: accounts.items[index].isInventory,
          taxCreditable: item.isTaxCreditable !== false,
          accrualCleared: item.accrualCleared,
        })),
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

    await po.save({ session });
    bill.journalTransaction = journal._id;
    bill.payableAccount = accounts.payable;
    bill.status = BILL_STATUS.VERIFIED;
    bill.paidAmount = 0;
    bill.remainingAmount = bill.finalAmount;
    bill.verifiedAt = new Date();
    bill.verifiedBy = actor.id;
    if (bill.variances.length > 0) bill.varianceAcknowledgedBy = actor.id;
    bill.updatedBy = actor.id;
    await bill.save({ session });

    await session.commitTransaction();
    logger.info('Tagihan vendor diverifikasi dan dijurnal', {
      id: bill.id,
      transactionNumber: bill.transactionNumber,
      journal: journal.id,
      finalAmount: bill.finalAmount,
    });
    return bill;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Void a bill that has no payment: the journal is reversed and the billed quantities go back to the PO.
 * @returns {Promise<PurchaseBill>}
 */
const voidPurchaseBill = async (billId, reason, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const bill = await getPurchaseBillById(billId, site, { session });
    common.assertStatus(
      bill,
      [BILL_STATUS.DRAFT, BILL_STATUS.VERIFIED],
      'Tagihan yang sudah dibayar atau dibatalkan tidak bisa dibatalkan'
    );
    if (bill.returnedAmount > 0 || bill.creditAppliedAmount > 0) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Tagihan sudah dikurangi retur atau kredit. Batalkan retur atau alokasi kredit itu terlebih dahulu'
      );
    }
    if (bill.paidAmount > 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tagihan sudah dibayar. Batalkan payment voucher terlebih dahulu');
    }
    const { PurchaseReturn } = mongoose.models;
    if (PurchaseReturn && (await PurchaseReturn.exists({ site, bill: bill._id, status: 'POSTED' }))) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tagihan sudah punya retur. Batalkan retur itu terlebih dahulu');
    }
    // the payment module is loaded lazily: it needs this module's model, not the other way round
    const { PurchasePayment } = mongoose.models;
    if (
      PurchasePayment &&
      (await PurchasePayment.exists({ site, 'items.bill': bill._id, status: { $in: OPEN_PAYMENT_STATUSES } }))
    ) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Tagihan masih dipakai payment voucher. Batalkan atau tolak voucher itu terlebih dahulu'
      );
    }

    const wasVerified = bill.status === BILL_STATUS.VERIFIED;
    if (wasVerified) {
      await common.assertPeriodOpen(bill.transactionDate, site);
      await journalService.voidJournalTransaction(bill.journalTransaction, userId, { session, bypassSourceBlock: true });
    }

    const po = await PurchaseOrder.findOne({ _id: bill.purchaseOrder, site }).session(session);
    if (po) {
      releaseBilling(po, bill.items);
      if (wasVerified) restoreAccrual(po, bill.items);
      await po.save({ session });
    }

    bill.status = BILL_STATUS.VOID;
    bill.voidReason = reason;
    bill.remainingAmount = 0;
    bill.updatedBy = userId;
    await bill.save({ session });

    await session.commitTransaction();
    logger.info('Tagihan vendor dibatalkan', { id: bill.id, by: userId });
    return bill;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** Add uploaded files to a bill that is not void. */
const addPurchaseBillAttachments = async (billId, files, site) => {
  const doc = await getPurchaseBillById(billId, site);
  if (doc.status === BILL_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Lampiran tidak bisa ditambahkan pada tagihan yang dibatalkan');
  }
  return common.addAttachments(doc, files, site);
};

module.exports = {
  getPurchaseBillById,
  createPurchaseBill,
  getPurchaseBills,
  updatePurchaseBill,
  verifyPurchaseBill,
  voidPurchaseBill,
  addPurchaseBillAttachments,
};
