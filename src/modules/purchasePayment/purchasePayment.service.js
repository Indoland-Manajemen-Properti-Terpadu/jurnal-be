const httpStatus = require('http-status');
const mongoose = require('mongoose');
const moment = require('moment-timezone');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');
const { PurchasePayment } = require('./purchasePayment.model');
const {
  PAYMENT_STATUS,
  PAYMENT_TYPE,
  PAYMENT_EDITABLE_STATUSES,
  PAYMENT_RESERVING_STATUSES,
  PAYMENT_VOIDABLE_STATUSES,
} = require('./purchasePayment.constant');
const { buildPaymentJournalLines } = require('./purchasePayment.journal');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { PO_RECEIVABLE_STATUSES } = require('../purchaseOrder/purchaseOrder.constant');
const { BILL_PAYABLE_STATUSES } = require('../purchaseBill/purchaseBill.constant');
const { billRemaining, billStatusAfterSettlement } = require('../purchaseBill/purchaseBill.calc');
const { Contact } = require('../contact/contact.model');
const { Account } = require('../account/account.model');
const { PaymentMethod } = require('../paymentMethod/paymentMethod.model');
const { APPROVAL_DOC, JOURNAL_SOURCE } = require('../purchase/purchase.constant');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const approval = require('../purchase/purchaseApproval.common');
const journalService = require('../journal/journal.service');
const common = require('../purchase/purchase.common');

const SORTABLE = ['transactionDate', 'createdAt', 'transactionNumber', 'totalAmount'];

const idOf = (value) => (value && value._id ? value._id : value) || null;

const getPurchasePaymentById = async (paymentId, site, { session } = {}) => {
  const doc = await PurchasePayment.findOne({ _id: paymentId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Payment voucher tidak ditemukan');
  return doc;
};

/** Amount that other open vouchers (draft, waiting or approved) already hold of each bill. */
const reservedByBill = async (site, billIds, excludeId, session) => {
  const ids = billIds.map((id) => new mongoose.Types.ObjectId(String(id)));
  const match = {
    site: new mongoose.Types.ObjectId(String(site)),
    deleted: false,
    status: { $in: PAYMENT_RESERVING_STATUSES },
    'items.bill': { $in: ids },
  };
  if (excludeId) match._id = { $ne: new mongoose.Types.ObjectId(String(excludeId)) };
  const rows = await PurchasePayment.aggregate([
    { $match: match },
    { $unwind: '$items' },
    { $match: { 'items.bill': { $in: ids } } },
    { $group: { _id: '$items.bill', amount: { $sum: '$items.amount' } } },
  ]).session(session || null);
  return new Map(rows.map((r) => [String(r._id), r.amount]));
};

/**
 * Check the bills of a voucher: they belong to the vendor, are verified, and each amount fits in what is left
 * of the bill after other open vouchers.
 * @returns {Promise<{items: Array<{bill, amount}>, totalAmount: number}>}
 */
const prepareItems = async ({ items, vendorId, site, excludeId, session, paymentDate }) => {
  const billIds = items.map((i) => String(i.bill));
  if (new Set(billIds).size !== billIds.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Tagihan tidak boleh dobel');

  const bills = await PurchaseBill.find({ _id: { $in: billIds }, site }).session(session || null);
  const billOf = new Map(bills.map((b) => [String(b._id), b]));
  const reserved = await reservedByBill(site, billIds, excludeId, session);

  const prepared = items.map((item) => {
    const bill = billOf.get(String(item.bill));
    if (!bill) throw new ApiError(httpStatus.NOT_FOUND, 'Tagihan vendor tidak ditemukan');
    if (String(idOf(bill.vendor)) !== String(vendorId)) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Tagihan ${bill.transactionNumber} bukan milik vendor yang dipilih`);
    }
    if (paymentDate && moment(paymentDate).isBefore(bill.transactionDate, 'day')) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Tanggal bayar tidak boleh sebelum tanggal tagihan ${bill.transactionNumber}`
      );
    }
    if (!BILL_PAYABLE_STATUSES.includes(bill.status)) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Tagihan ${bill.transactionNumber} belum diverifikasi atau sudah lunas/dibatalkan`
      );
    }
    const available = round(bill.remainingAmount - (reserved.get(String(bill._id)) || 0), 2);
    if (round(item.amount, 2) > available) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Jumlah bayar melebihi sisa hutang tagihan ${bill.transactionNumber} (tersedia ${available})`
      );
    }
    return { bill: bill._id, amount: round(item.amount, 2) };
  });
  return {
    items: prepared,
    totalAmount: round(
      prepared.reduce((sum, i) => sum + i.amount, 0),
      2
    ),
  };
};

/**
 * Items and total of a voucher: the bills of a payment (checked by `prepareItems`), nothing for an advance, whose
 * amount is the total.
 */
const prepareVoucher = async ({ type, amount, ...rest }) => {
  if (type === PAYMENT_TYPE.ADVANCE) return { items: [], totalAmount: round(amount, 2) };
  return prepareItems(rest);
};

/** The PO of an advance must be an approved PO of the same vendor. */
const assertAdvanceOrder = async (purchaseOrder, vendorId, site) => {
  if (!purchaseOrder) return;
  const po = await PurchaseOrder.findOne({ _id: purchaseOrder, site });
  if (!po) throw new ApiError(httpStatus.NOT_FOUND, 'Purchase order tidak ditemukan');
  if (String(idOf(po.vendor)) !== String(vendorId)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'PO bukan milik vendor yang dipilih');
  }
  common.assertStatus(
    po,
    PO_RECEIVABLE_STATUSES,
    'Uang muka hanya bisa untuk PO yang sudah disetujui dan belum selesai diterima'
  );
};

const assertAccountsExist = async ({ depositAccount, paymentMethod }, site) => {
  if (depositAccount && !(await Account.exists({ _id: depositAccount, site }))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Akun kas/bank tidak ditemukan');
  }
  if (paymentMethod && !(await PaymentMethod.exists({ _id: paymentMethod, site }))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Metode pembayaran tidak ditemukan');
  }
};

/**
 * Create a payment voucher (DRAFT) for verified bills of one vendor.
 * @param {Object} data - validated body
 * @param {string} site
 * @param {string} userId
 * @returns {Promise<PurchasePayment>}
 */
const createPurchasePayment = async (data, site, userId) => {
  await common.getSupplier(data.vendor, site);
  await assertAccountsExist(data, site);

  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    await assertAdvanceOrder(data.purchaseOrder, data.vendor, site);
    const prepared = await prepareVoucher({
      type: data.type,
      amount: data.amount,
      items: data.items,
      vendorId: data.vendor,
      site,
      session,
      paymentDate: data.transactionDate,
    });
    const transactionNumber = await generatePurchaseNumber(site, 'paymentVoucher', { session });
    const [doc] = await PurchasePayment.create(
      [
        {
          ...data,
          ...prepared,
          paymentMethod: data.paymentMethod || null,
          purchaseOrder: data.purchaseOrder || null,
          depositAccount: data.depositAccount || null,
          site,
          transactionNumber,
          status: PAYMENT_STATUS.DRAFT,
          createdBy: userId,
          updatedBy: userId,
        },
      ],
      { session }
    );
    await session.commitTransaction();
    logger.info('Payment voucher dibuat', { id: doc.id, transactionNumber, totalAmount: doc.totalAmount });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * List vouchers with filters and pagination.
 */
const getPurchasePayments = async (site, query = {}) => {
  const filter = { site };
  if (query.status) filter.status = query.status;
  if (query.vendor) filter.vendor = query.vendor;
  if (query.bill) filter['items.bill'] = query.bill;
  if (query.type) filter.type = query.type;
  if (query.search) Object.assign(filter, common.numberSearch(query.search));
  if (query.startDate || query.endDate) {
    filter.transactionDate = {};
    if (query.startDate) filter.transactionDate.$gte = new Date(query.startDate);
    if (query.endDate) filter.transactionDate.$lte = new Date(query.endDate);
  }
  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const sortBy = `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`;
  return PurchasePayment.paginate(filter, { sortBy, page: query.page, limit: query.limit, autopopulate: true });
};

/** Update a voucher that is still a draft or was rejected. */
const updatePurchasePayment = async (paymentId, data, site, userId) => {
  await assertAccountsExist(data, site);
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchasePaymentById(paymentId, site, { session });
    common.assertStatus(
      doc,
      PAYMENT_EDITABLE_STATUSES,
      'Hanya payment voucher berstatus draft atau ditolak yang bisa diubah'
    );

    const isAdvance = doc.type === PAYMENT_TYPE.ADVANCE;
    if (isAdvance && data.items) throw new ApiError(httpStatus.BAD_REQUEST, 'Uang muka tidak punya tagihan');
    if (!isAdvance && (data.amount !== undefined || data.purchaseOrder !== undefined)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Jumlah dan PO hanya untuk uang muka');
    }
    const { items, amount, ...rest } = data;
    Object.assign(doc, rest);
    if (data.purchaseOrder !== undefined) doc.purchaseOrder = data.purchaseOrder || null;
    await assertAdvanceOrder(doc.purchaseOrder, idOf(doc.vendor), site);
    if (data.paymentMethod === '') doc.paymentMethod = null;
    if (data.depositAccount === '') doc.depositAccount = null;
    const prepared = await prepareVoucher({
      type: doc.type,
      amount: amount ?? doc.totalAmount,
      items: items || doc.items.map((i) => ({ bill: idOf(i.bill), amount: i.amount })),
      vendorId: idOf(doc.vendor),
      site,
      paymentDate: doc.transactionDate,
      excludeId: doc._id,
      session,
    });
    Object.assign(doc, prepared);
    doc.updatedBy = userId;
    await doc.save({ session });
    await session.commitTransaction();
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** Send a draft or rejected voucher to approval; the bills are checked again. */
const submitPurchasePayment = async (paymentId, site, userId) => {
  const doc = await getPurchasePaymentById(paymentId, site);
  common.assertStatus(
    doc,
    PAYMENT_EDITABLE_STATUSES,
    'Hanya payment voucher berstatus draft atau ditolak yang bisa diajukan'
  );
  await prepareVoucher({
    type: doc.type,
    amount: doc.totalAmount,
    items: doc.items.map((i) => ({ bill: idOf(i.bill), amount: i.amount })),
    vendorId: idOf(doc.vendor),
    site,
    paymentDate: doc.transactionDate,
    excludeId: doc._id,
  });
  approval.submitForApproval(doc, APPROVAL_DOC.PAYMENT, {
    amount: doc.totalAmount,
    highValueLimit: await common.getHighValueLimit(site),
  });
  doc.status = PAYMENT_STATUS.PENDING_APPROVAL;
  doc.updatedBy = userId;
  await doc.save();
  logger.info('Payment voucher diajukan', { id: doc.id, transactionNumber: doc.transactionNumber });
  return doc;
};

/** Approve the waiting level; the voucher is APPROVED after the last level and can then be paid. */
const approvePurchasePayment = async (paymentId, site, actor, note) => {
  const doc = await getPurchasePaymentById(paymentId, site);
  common.assertStatus(doc, [PAYMENT_STATUS.PENDING_APPROVAL], 'Payment voucher tidak sedang menunggu persetujuan');
  const isLast = approval.recordApproval(doc, APPROVAL_DOC.PAYMENT, actor, note, {
    segregation: await common.getSegregationOfDuties(site),
  });
  if (isLast) doc.status = PAYMENT_STATUS.APPROVED;
  doc.updatedBy = actor.id;
  await doc.save();
  logger.info('Payment voucher disetujui', { id: doc.id, by: actor.id, final: isLast });
  return doc;
};

/** Reject the voucher; it goes back to its maker (REJECTED). */
const rejectPurchasePayment = async (paymentId, site, actor, reason) => {
  const doc = await getPurchasePaymentById(paymentId, site);
  common.assertStatus(doc, [PAYMENT_STATUS.PENDING_APPROVAL], 'Payment voucher tidak sedang menunggu persetujuan');
  approval.recordRejection(doc, APPROVAL_DOC.PAYMENT, actor, reason, {
    segregation: await common.getSegregationOfDuties(site),
  });
  doc.status = PAYMENT_STATUS.REJECTED;
  doc.updatedBy = actor.id;
  await doc.save();
  logger.info('Payment voucher ditolak', { id: doc.id, by: actor.id });
  return doc;
};

/**
 * Pay an approved voucher: the money leaves cash or bank, accounts payable is reduced (journal posted) and the
 * bills become PARTIAL_PAID or PAID, all in one transaction.
 * @returns {Promise<PurchasePayment>}
 */
const payPurchasePayment = async (paymentId, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchasePaymentById(paymentId, site, { session });
    common.assertStatus(doc, [PAYMENT_STATUS.APPROVED], 'Hanya payment voucher yang sudah disetujui yang bisa dibayar');
    approval.assertDifferentUser(
      doc.createdBy,
      actor,
      'Pembayaran harus dilakukan oleh orang yang berbeda dari pembuat voucher',
      await common.getSegregationOfDuties(site)
    );
    await common.assertPeriodOpen(doc.transactionDate, site);

    const isAdvance = doc.type === PAYMENT_TYPE.ADVANCE;
    // the bills may have changed since the voucher was approved
    await prepareVoucher({
      type: doc.type,
      amount: doc.totalAmount,
      items: doc.items.map((i) => ({ bill: idOf(i.bill), amount: i.amount })),
      vendorId: idOf(doc.vendor),
      site,
      paymentDate: doc.transactionDate,
      excludeId: doc._id,
      session,
    });

    const method = doc.paymentMethod
      ? await PaymentMethod.findOne({ _id: idOf(doc.paymentMethod), site }).session(session)
      : null;
    const depositAccount =
      idOf(doc.depositAccount) ||
      idOf(method && method.defaultAccount) ||
      (await common.getMappedAccount(site, 'default_deposit_account'));
    const adminFee = method && method.adminFee > 0 ? method.adminFee : 0;
    const feeAccount =
      adminFee > 0 ? idOf(method.feeAccount) || (await common.getMappedAccount(site, 'admin_fee_expense')) : null;

    const bills = await PurchaseBill.find({ _id: { $in: doc.items.map((i) => idOf(i.bill)) }, site }).session(session);
    const billOf = new Map(bills.map((b) => [String(b._id), b]));
    const vendor = await Contact.findOne({ _id: idOf(doc.vendor), site }).session(session);
    const fallbackPayable =
      idOf(vendor.mappingAccount && vendor.mappingAccount.apAccount) ||
      (await common.getMappedAccount(site, 'accounts_payable'));
    // an advance is an asset until bills use it: it is debited to the advance account instead of accounts payable
    const advanceAccount = isAdvance ? await common.getMappedAccount(site, 'purchase_advance_payment') : null;
    const payables = isAdvance
      ? [{ account: advanceAccount, amount: doc.totalAmount }]
      : doc.items.map((item) => ({
          account: idOf(billOf.get(String(idOf(item.bill))).payableAccount) || fallbackPayable,
          amount: item.amount,
        }));

    const description = `${isAdvance ? 'Uang muka pembelian' : 'Pembayaran pembelian'} ${doc.transactionNumber}`;
    let transactionDetail;
    try {
      transactionDetail = buildPaymentJournalLines({
        payables,
        depositAccount,
        feeAccount,
        feeAmount: adminFee,
        description,
      });
    } catch (error) {
      throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, error.message);
    }
    const journal = await journalService.createJournalTransaction(
      {
        site,
        transactionDate: doc.transactionDate,
        notes: doc.referenceNumber ? `${description} (${doc.referenceNumber})` : description,
        transactionDetail,
        sourceType: isAdvance ? JOURNAL_SOURCE.ADVANCE : JOURNAL_SOURCE.PAYMENT,
        sourceId: doc._id,
        tags: doc.tags,
      },
      session,
      actor.id
    );

    // eslint-disable-next-line no-restricted-syntax
    for (const item of doc.items) {
      const bill = billOf.get(String(idOf(item.bill)));
      bill.paidAmount = round(bill.paidAmount + item.amount, 2);
      bill.remainingAmount = billRemaining(bill);
      bill.status = billStatusAfterSettlement(bill);
      bill.updatedBy = actor.id;
      // eslint-disable-next-line no-await-in-loop
      await bill.save({ session });
    }

    doc.depositAccount = depositAccount;
    doc.advanceAccount = advanceAccount;
    doc.adminFee = adminFee;
    doc.journalTransaction = journal._id;
    doc.status = PAYMENT_STATUS.PAID;
    doc.paidAt = new Date();
    doc.paidBy = actor.id;
    doc.updatedBy = actor.id;
    await doc.save({ session });

    await session.commitTransaction();
    logger.info('Payment voucher dibayar dan dijurnal', {
      id: doc.id,
      transactionNumber: doc.transactionNumber,
      journal: journal.id,
      totalAmount: doc.totalAmount,
    });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Void a voucher. A paid one reverses its journal and gives the amounts back to its bills.
 * @returns {Promise<PurchasePayment>}
 */
const voidPurchasePayment = async (paymentId, reason, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchasePaymentById(paymentId, site, { session });
    common.assertStatus(doc, PAYMENT_VOIDABLE_STATUSES, 'Payment voucher sudah dibatalkan');

    if (doc.status === PAYMENT_STATUS.PAID) {
      if (doc.advanceAppliedAmount > 0) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          'Uang muka sudah dipakai pada tagihan. Batalkan alokasi kredit itu terlebih dahulu'
        );
      }
      await common.assertPeriodOpen(doc.transactionDate, site);
      await journalService.voidJournalTransaction(doc.journalTransaction, userId, { session, bypassSourceBlock: true });
      const bills = await PurchaseBill.find({ _id: { $in: doc.items.map((i) => idOf(i.bill)) }, site }).session(session);
      const billOf = new Map(bills.map((b) => [String(b._id), b]));
      // eslint-disable-next-line no-restricted-syntax
      for (const item of doc.items) {
        const bill = billOf.get(String(idOf(item.bill)));
        bill.paidAmount = Math.max(0, round(bill.paidAmount - item.amount, 2));
        bill.remainingAmount = billRemaining(bill);
        bill.status = billStatusAfterSettlement(bill);
        bill.updatedBy = userId;
        // eslint-disable-next-line no-await-in-loop
        await bill.save({ session });
      }
    }

    doc.status = PAYMENT_STATUS.VOID;
    doc.approvalStage = null;
    doc.voidReason = reason;
    doc.updatedBy = userId;
    await doc.save({ session });

    await session.commitTransaction();
    logger.info('Payment voucher dibatalkan', { id: doc.id, by: userId });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** Add uploaded files to a voucher that is not void. */
const addPurchasePaymentAttachments = async (paymentId, files, site) => {
  const doc = await getPurchasePaymentById(paymentId, site);
  if (doc.status === PAYMENT_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Lampiran tidak bisa ditambahkan pada voucher yang dibatalkan');
  }
  return common.addAttachments(doc, files, site);
};

module.exports = {
  getPurchasePaymentById,
  createPurchasePayment,
  getPurchasePayments,
  updatePurchasePayment,
  submitPurchasePayment,
  approvePurchasePayment,
  rejectPurchasePayment,
  payPurchasePayment,
  voidPurchasePayment,
  addPurchasePaymentAttachments,
};
