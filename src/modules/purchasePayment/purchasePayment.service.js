const httpStatus = require('http-status');
const mongoose = require('mongoose');
const moment = require('moment-timezone');
const { queryList } = require('../purchase/purchase.listQuery');
const { periodFilter, resolvePeriod } = require('../purchase/purchase.period');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');
const { PurchasePayment } = require('./purchasePayment.model');
const {
  PAYMENT_STATUS,
  PAYMENT_STATUS_LABEL,
  PAYMENT_VOIDABLE_STATUSES,
  isPayableVoucher,
} = require('./purchasePayment.constant');
const { PurchasePaymentRequest } = require('./paymentRequest.model');
const { PAYMENT_REQUEST_STATUS, PAYMENT_REQUEST_KIND } = require('./paymentRequest.constant');
const { buildPaymentJournalLines } = require('./purchasePayment.journal');
const { paidAdvanceVoucherBlockReason } = require('../purchaseOrder/purchaseOrder.advanceCancellation.rules');
const { pendingLines, voucherIdsOf, withoutVoucher, statusFromVouchers } = require('./paymentRequest.vouchers');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { BILL_PAYABLE_STATUSES } = require('../purchaseBill/purchaseBill.constant');
const { SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const { billRemaining, billStatusAfterSettlement } = require('../purchaseBill/purchaseBill.calc');
const orderService = require('../purchaseOrder/purchaseOrder.service');
const { Contact } = require('../contact/contact.model');
const { PaymentMethod } = require('../paymentMethod/paymentMethod.model');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const { JOURNAL_SOURCE } = require('../purchase/purchase.constant');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const engine = require('../approval/approval.engine');
const approvalService = require('../approval/approval.service');
const journalService = require('../journal/journal.service');
const common = require('../purchase/purchase.common');
const required = require('../purchase/purchase.required');
const { refsOf, pick } = require('../purchase/purchase.refs');
const { journalsOf } = require('../purchase/purchase.journals');
const { paymentStagesForLines, paymentStagesForOrder } = require('../purchase/paymentStage');
const { getFundingAccount, assertFundingAvailable } = require('./paymentRequest.funding');
const { resolveAdminFeeAccount } = require('./purchasePayment.fee');
const { getDecimalPrecision } = require('../setting/setting.service');
const refundFlow = require('../saleReturn/saleReturn.refundFlow');

const SORTABLE = ['transactionDate', 'createdAt', 'transactionNumber', 'totalAmount'];

const idOf = (value) => (value && value._id ? value._id : value) || null;
const sameId = (a, b) => String(idOf(a)) === String(idOf(b));
const paymentStageOf = (item, billStagesById, scheduleOrdersById) => {
  if (item.saleReturn) return [];
  if (item.bill) return billStagesById.get(String(idOf(item.bill))) || [];
  return paymentStagesForOrder(scheduleOrdersById.get(String(idOf(item.purchaseOrder))), [SCHEDULE_KIND.ADVANCE]);
};

const getPurchasePaymentById = async (paymentId, site, { session } = {}) => {
  const doc = await PurchasePayment.findOne({ _id: paymentId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Payment voucher tidak ditemukan');
  return doc;
};

/** Numbers of what several vouchers pay (requests, bills, orders), on their lines, by voucher id. */
const linesOf = async (vouchers, site) => {
  const items = vouchers.flatMap((v) => v.items || []);
  const billIds = items.map((item) => item.bill).filter(Boolean);
  const [requests, bills, orders, billStageDocs, saleReturns] = await Promise.all([
    refsOf(
      'PurchasePaymentRequest',
      items.map((i) => i.paymentRequest),
      site
    ),
    refsOf(
      'PurchaseBill',
      items.map((i) => i.bill),
      site
    ),
    refsOf(
      'PurchaseOrder',
      items.map((i) => i.purchaseOrder),
      site
    ),
    PurchaseBill.find({ _id: { $in: billIds }, site })
      .setOptions({ autopopulate: false })
      .select('items.purchaseOrder items.purchaseOrderItem')
      .lean(),
    refsOf(
      'SaleReturn',
      items.map((item) => item.saleReturn),
      site
    ),
  ]);
  const scheduleOrderIds = [
    ...items.map((item) => item.purchaseOrder).filter(Boolean),
    ...billStageDocs.flatMap((bill) => (bill.items || []).map((line) => line.purchaseOrder).filter(Boolean)),
  ];
  const scheduleOrders = scheduleOrderIds.length
    ? await PurchaseOrder.find({ _id: { $in: scheduleOrderIds }, site })
        .setOptions({ autopopulate: false })
        .select('transactionNumber termSnapshot.periodUnit items._id items.schedule')
        .lean()
    : [];
  const scheduleOrdersById = new Map(scheduleOrders.map((order) => [String(order._id), order]));
  const billStagesById = new Map(
    billStageDocs.map((bill) => [String(bill._id), paymentStagesForLines(bill.items, scheduleOrdersById)])
  );
  return new Map(
    vouchers.map((v) => [
      String(v._id),
      {
        itemRefs: (v.items || []).map((i) => ({
          paymentRequest: pick(requests, i.paymentRequest),
          bill: pick(bills, i.bill),
          purchaseOrder: pick(orders, i.purchaseOrder),
          saleReturn: pick(saleReturns, i.saleReturn),
          kind: i.kind,
          amount: i.amount,
          paymentStages: paymentStageOf(i, billStagesById, scheduleOrdersById),
        })),
      },
    ])
  );
};

const baseView = (doc, actor) => ({
  ...doc.toJSON(),
  statusLabel: doc.status === PAYMENT_STATUS.DRAFT && doc.approvalRequired ? 'Draf' : PAYMENT_STATUS_LABEL[doc.status],
  ...engine.approvalView(doc, actor),
});

/** One voucher as the screens need it, with its payment journal (and its reversal when voided after paying). */
/**
 * When this voucher paid the last termin of an order that holds retention, tell it: the termin is paid, the retention is
 * still held and may be released from a date (the order is then in its maintenance period).
 */
const retentionNoticesOf = async (doc, site) => {
  if (doc.status !== PAYMENT_STATUS.PAID) return [];
  const bills = await PurchaseBill.find({ _id: { $in: doc.items.filter((i) => i.bill).map((i) => idOf(i.bill)) }, site })
    .setOptions({ autopopulate: false })
    .select('transactionNumber kind purchaseOrders')
    .lean();
  const orderIds = [
    ...new Set(bills.filter((b) => b.kind !== 'RETENTION_RELEASE').flatMap((b) => b.purchaseOrders.map(String))),
  ];
  if (orderIds.length === 0) return [];
  // eslint-disable-next-line global-require
  const release = require('../purchaseBill/purchaseBill.release');
  const orders = await PurchaseOrder.find({ _id: { $in: orderIds }, site, status: 'MAINTENANCE' })
    .setOptions({ autopopulate: false })
    .select('transactionNumber isService retention')
    .lean();
  const states = await release.retentionStatesOf(orders, site);
  return orders.map((order) => {
    const state = states.get(String(order._id));
    return {
      purchaseOrder: String(order._id),
      transactionNumber: order.transactionNumber,
      balance: state.balance,
      releasableFrom: state.releasableFrom,
      maintenanceMonths: order.retention.maintenanceMonths || 0,
      maintenanceDuration:
        order.retention.maintenanceDuration == null
          ? order.retention.maintenanceMonths || 0
          : order.retention.maintenanceDuration,
      maintenanceUnit: order.retention.maintenanceUnit || 'month',
      message: `Faktur terakhir ${order.transactionNumber} lunas, retensi masih ditahan`,
    };
  });
};

const toView = async (doc, site, actor) => ({
  ...baseView(doc, actor),
  ...(await linesOf([doc], site)).get(String(doc._id)),
  retentionNotices: await retentionNoticesOf(doc, site),
  journals: await journalsOf([{ id: doc.journalTransaction, role: 'PAYMENT', label: 'Pembayaran' }], site),
});

const assertAccountsExist = async ({ depositAccount, paymentMethod }, site) => {
  if (depositAccount) {
    await getFundingAccount(depositAccount, site);
    await assertPostableAccounts([depositAccount]);
  }
  if (paymentMethod && !(await PaymentMethod.exists({ _id: paymentMethod, site }))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Metode pembayaran tidak ditemukan');
  }
};

const paymentSourceOf = (requests, requestedAccount) => {
  const accounts = [
    ...new Set(
      requests
        .map((request) => idOf(request.depositAccount))
        .filter(Boolean)
        .map(String)
    ),
  ];
  if (accounts.length > 1) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Payment request memakai rekening sumber berbeda; buat PV terpisah');
  }
  if (accounts.length && requestedAccount && !sameId(accounts[0], requestedAccount)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Rekening sumber PV harus sama dengan rekening Dibayarkan dari pada PR');
  }
  return accounts[0] || requestedAccount || null;
};

const paymentScheduleOf = (requests) => {
  const dates = [
    ...new Set(
      requests
        .map((request) => request.paymentSchedule && new Date(request.paymentSchedule).toISOString().slice(0, 10))
        .filter(Boolean)
    ),
  ];
  if (dates.length > 1) throw new ApiError(httpStatus.BAD_REQUEST, 'Jadwal bayar PR berbeda; buat PV terpisah');
  return dates.length ? new Date(dates[0]) : null;
};

/** Voucher lines of the requests for one vendor: one per down payment, one per bill of a settlement not on a voucher yet. */
const itemsOf = (requests, vendorId) =>
  requests.flatMap((request) =>
    pendingLines(request)
      .filter((line) => sameId(line.vendor, vendorId))
      .map((line) => {
        const base = { paymentRequest: request._id, kind: request.kind, amount: line.amount };
        if (line.refund) return { ...base, saleReturn: line.saleReturn };
        if (line.dp) return { ...base, purchaseOrder: line.purchaseOrder };
        return { ...base, bill: line.bill };
      })
  );

/** The requests of a voucher request, approved and found. @throws {ApiError} 404 / 400 */
const loadApprovedRequests = async (paymentRequests, site, session) => {
  const ids = [...new Set(paymentRequests.map(String))];
  const requests = await PurchasePaymentRequest.find({ _id: { $in: ids }, site }).session(session);
  if (requests.length !== ids.length) throw new ApiError(httpStatus.NOT_FOUND, 'Payment request tidak ditemukan');
  requests.forEach((r) => {
    if (r.status !== PAYMENT_REQUEST_STATUS.APPROVED) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Payment request ${r.transactionNumber} belum disetujui atau sudah diproses`
      );
    }
  });
  return requests;
};

/** Set the status of requests from their vouchers (a voucher issued, paid or voided) and save them. */
const syncRequests = async (requests, userId, session) => {
  const voucherIds = [...new Set(requests.flatMap((r) => voucherIdsOf(r)))];
  const vouchers = voucherIds.length
    ? await PurchasePayment.find({ _id: { $in: voucherIds } })
        .setOptions({ autopopulate: false })
        .select('status')
        .session(session)
    : [];
  const statusOf = new Map(vouchers.map((v) => [String(v._id), v.status]));
  // eslint-disable-next-line no-restricted-syntax
  for (const request of requests) {
    const status = statusFromVouchers(request, statusOf);
    request.status = status;
    request.paidAt = status === PAYMENT_REQUEST_STATUS.PAID ? request.paidAt || new Date() : null;
    request.updatedBy = userId;
    // eslint-disable-next-line no-await-in-loop
    await request.save({ session });
  }
};

/**
 * Issue the voucher of one vendor from the lines of the requests that are for that vendor. The lines are marked as held by
 * the voucher; a request is PROCESSED when every line (of every vendor) has a voucher.
 */
const issueVoucherInSession = async ({ vendorId, requests, data, site, userId, session, approvalRequired }) => {
  const vendor = await Contact.findOne({ _id: vendorId, site }).session(session);
  const refundOnly = requests.every((request) => request.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND);
  common.assertComplete(
    refundOnly
      ? required.voucherIssueErrors(data, { bankAccounts: [{ accountNumber: requests[0].recipientBank?.accountNumber }] })
      : required.voucherIssueErrors(data, vendor),
    `Payment voucher belum bisa diterbitkan${vendor ? ` (${vendor.displayName})` : ''}`
  );
  const items = itemsOf(requests, vendorId);
  if (items.length === 0) throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ada tagihan vendor ini yang siap dibayar');
  const involved = requests.filter((r) => items.some((i) => String(i.paymentRequest) === String(r._id)));
  const depositAccount = paymentSourceOf(involved, data.depositAccount);
  if (depositAccount) await getFundingAccount(depositAccount, site, session);
  const transactionNumber = await generatePurchaseNumber(site, 'paymentVoucher', { session });
  const [doc] = await PurchasePayment.create(
    [
      {
        site,
        transactionNumber,
        transactionDate: data.transactionDate,
        paymentSchedule: paymentScheduleOf(involved),
        vendor: vendorId,
        paymentRequests: involved.map((r) => r._id),
        items,
        totalAmount: round(
          items.reduce((sum, i) => sum + i.amount, 0),
          2
        ),
        paymentMethod: data.paymentMethod || null,
        depositAccount,
        recipientBank: refundOnly ? involved[0].recipientBank : undefined,
        referenceNumber: data.referenceNumber,
        tags: data.tags,
        memo: data.memo,
        status: approvalRequired ? PAYMENT_STATUS.DRAFT : PAYMENT_STATUS.ISSUED,
        approvalRequired,
        issuedAt: approvalRequired ? null : new Date(),
        issuedBy: approvalRequired ? null : userId,
        createdBy: userId,
        updatedBy: userId,
      },
    ],
    { session }
  );
  involved.forEach((request) => {
    if ([PAYMENT_REQUEST_KIND.DP, PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND].includes(request.kind)) {
      // eslint-disable-next-line no-param-reassign
      request.paymentVoucher = doc._id;
    } else {
      request.items.forEach((item) => {
        const own = !item.voucher && sameId(item.vendor || request.vendor, vendorId);
        // eslint-disable-next-line no-param-reassign
        if (own) item.voucher = doc._id;
      });
      if (!request.paymentVoucher) request.paymentVoucher = doc._id;
    }
    request.paymentVouchers.push(doc._id);
  });
  await syncRequests(involved, userId, session);
  // eslint-disable-next-line no-restricted-syntax
  for (const request of involved.filter((r) => r.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND)) {
    // eslint-disable-next-line no-await-in-loop
    await refundFlow.linkRefundVoucher(request, doc, site, userId, session);
  }
  logger.info('Payment voucher dibuat', { id: doc.id, transactionNumber, totalAmount: doc.totalAmount });
  return doc;
};

/**
 * The cashier issues a voucher of one vendor for approved payment requests. A request of several vendors needs `vendor`
 * (only that vendor's bills go on the voucher); `createPurchasePaymentsByVendor` issues one voucher per vendor at once.
 */
const createPurchasePayment = async (data, site, userId) => {
  await assertAccountsExist(data, site);
  const approvalRequired = await approvalService.isEnabled(site, 'PURCHASE_PAYMENT_VOUCHER');
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const requests = await loadApprovedRequests(data.paymentRequests, site, session);
    if (requests.some((r) => r.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND) && requests.length !== 1) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Refund retur harus dibuat pada PV tersendiri');
    }
    const vendors = [...new Set(requests.flatMap((r) => pendingLines(r).map((l) => String(l.vendor))))];
    let vendorId = data.vendor;
    if (!vendorId) {
      if (vendors.length > 1) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          'Payment request ini untuk beberapa vendor. Pilih vendornya, atau terbitkan satu payment voucher per vendor sekaligus'
        );
      }
      [vendorId] = vendors;
    }
    const doc = await issueVoucherInSession({ vendorId, requests, data, site, userId, session, approvalRequired });
    await session.commitTransaction();
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Issue one voucher for each vendor of the payment requests, in one transaction (all or none). The payment stays per
 * vendor even when the vendors share one request.
 * @returns {Promise<PurchasePayment[]>} the vouchers, one per vendor
 */
const createPurchasePaymentsByVendor = async (data, site, userId) => {
  await assertAccountsExist(data, site);
  const approvalRequired = await approvalService.isEnabled(site, 'PURCHASE_PAYMENT_VOUCHER');
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const requests = await loadApprovedRequests(data.paymentRequests, site, session);
    if (requests.some((r) => r.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Refund retur harus dibuat pada PV tersendiri');
    }
    const vendors = [...new Set(requests.flatMap((r) => pendingLines(r).map((l) => String(l.vendor))))];
    const docs = [];
    // eslint-disable-next-line no-restricted-syntax
    for (const vendorId of vendors) {
      // eslint-disable-next-line no-await-in-loop
      docs.push(await issueVoucherInSession({ vendorId, requests, data, site, userId, session, approvalRequired }));
    }
    await session.commitTransaction();
    return docs;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const getPurchasePayments = async (site, query = {}, actor, options = {}) => {
  const filter = { site };
  if (query.status) filter.status = { $in: [].concat(query.status) };
  if (query.vendor) filter.vendor = query.vendor;
  if (query.bill) filter['items.bill'] = query.bill;
  if (query.paymentRequest) filter.paymentRequests = query.paymentRequest;
  if (query.search) Object.assign(filter, common.numberSearch(query.search));
  Object.assign(filter, periodFilter(query));
  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const sortBy = `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`;
  const result = await queryList(
    PurchasePayment,
    filter,
    {
      sortBy,
      page: query.page,
      limit: query.limit,
      // vendor, department, products and units as objects, like the detail
      autopopulate: true,
    },
    options.all
  );
  const lines = await linesOf(result.results, site);
  result.results = result.results.map((doc) => ({ ...baseView(doc, actor), ...lines.get(String(doc._id)) }));
  return { ...result, period: resolvePeriod(query) };
};

/** Change the payment details of a voucher that is not paid yet. */
const updatePurchasePayment = async (paymentId, data, site, userId) => {
  await assertAccountsExist(data, site);
  const doc = await getPurchasePaymentById(paymentId, site);
  common.assertStatus(
    doc,
    [PAYMENT_STATUS.DRAFT, PAYMENT_STATUS.ISSUED],
    'Hanya PV draf atau sudah diterbitkan yang bisa diubah'
  );
  const requests = await PurchasePaymentRequest.find({ _id: { $in: doc.paymentRequests }, site });
  if ((data.depositAccount === '' || data.depositAccount === null) && requests.some((request) => request.depositAccount)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Rekening sumber dari PR tidak dapat dikosongkan pada PV');
  }
  paymentSourceOf(requests, data.depositAccount === undefined ? doc.depositAccount : data.depositAccount);
  Object.assign(doc, data);
  if (data.paymentMethod === '') doc.paymentMethod = null;
  if (data.depositAccount === '') doc.depositAccount = null;
  doc.updatedBy = userId;
  return doc.save();
};

/** Submit the new PV to the site's Settings > Approval Flow. */
const submitPurchasePayment = async (paymentId, site, actor) => {
  const doc = await getPurchasePaymentById(paymentId, site);
  common.assertStatus(doc, [PAYMENT_STATUS.DRAFT], 'Hanya PV draf yang bisa diajukan');
  if (!doc.approvalRequired) throw new ApiError(httpStatus.BAD_REQUEST, 'PV lama sudah diterbitkan');
  if (!(await approvalService.isEnabled(site, 'PURCHASE_PAYMENT_VOUCHER'))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Approval PV tidak aktif untuk site ini; terbitkan PV langsung');
  }
  engine.submitForApproval(doc, await approvalService.getPlanFor(site, 'PURCHASE_PAYMENT_VOUCHER', doc.totalAmount));
  doc.status = PAYMENT_STATUS.PENDING_APPROVAL;
  doc.updatedBy = actor.id;
  await doc.save();
  return doc;
};

const approvePurchasePayment = async (paymentId, site, actor, note) => {
  const doc = await getPurchasePaymentById(paymentId, site);
  common.assertStatus(doc, [PAYMENT_STATUS.PENDING_APPROVAL], 'PV tidak menunggu persetujuan');
  const final = engine.recordApproval(doc, actor, note, { segregation: await common.getSegregationOfDuties(site) });
  if (final) doc.status = PAYMENT_STATUS.APPROVED;
  doc.updatedBy = actor.id;
  await doc.save();
  return doc;
};

/** Rejected or voided PVs release PR lines so another PV can be created. */
async function releaseVoucherRequests(doc, site, userId, session) {
  const requests = await PurchasePaymentRequest.find({ _id: { $in: doc.paymentRequests }, site }).session(session);
  requests.forEach((request) => {
    const released = withoutVoucher(request, doc._id);
    request.items = released.items;
    request.paymentVouchers = released.paymentVouchers;
    request.paymentVoucher = released.paymentVoucher;
  });
  await syncRequests(requests, userId, session);
  // eslint-disable-next-line no-restricted-syntax
  for (const request of requests.filter((r) => r.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND)) {
    // eslint-disable-next-line no-await-in-loop
    await refundFlow.unlinkRefundVoucher(request, doc, site, userId, session, await getDecimalPrecision(site));
  }
  return requests;
}

const rejectPurchasePayment = async (paymentId, site, actor, reason) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchasePaymentById(paymentId, site, { session });
    common.assertStatus(doc, [PAYMENT_STATUS.PENDING_APPROVAL], 'PV tidak menunggu persetujuan');
    engine.recordRejection(doc, actor, reason, { segregation: await common.getSegregationOfDuties(site) });
    doc.status = PAYMENT_STATUS.REJECTED;
    doc.updatedBy = actor.id;
    await doc.save({ session });
    await releaseVoucherRequests(doc, site, actor.id, session);
    await session.commitTransaction();
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const issuePurchasePayment = async (paymentId, site, actor) => {
  const doc = await getPurchasePaymentById(paymentId, site);
  if (doc.status === PAYMENT_STATUS.DRAFT && !(await approvalService.isEnabled(site, 'PURCHASE_PAYMENT_VOUCHER'))) {
    doc.approvalRequired = false;
  } else {
    common.assertStatus(doc, [PAYMENT_STATUS.APPROVED], 'PV belum disetujui');
  }
  doc.status = PAYMENT_STATUS.ISSUED;
  doc.issuedAt = new Date();
  doc.issuedBy = actor.id;
  doc.updatedBy = actor.id;
  await doc.save();
  return doc;
};

/**
 * Pay a voucher: the money leaves cash or bank (journal: Dr accounts payable of each bill, or Dr the advance
 * account of a down payment; Cr cash/bank), the bills and requests are settled, all in one transaction.
 * @param {Object} data - `{ paidAt?, referenceNumber?, depositAccount?, paymentMethod? }`
 */
const payPurchasePayment = async (paymentId, data, site, actor) => {
  await assertAccountsExist(data, site);
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchasePaymentById(paymentId, site, { session });
    if (!isPayableVoucher(doc)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'PV harus disetujui dan diterbitkan sebelum dibayar');
    }
    engine.assertDifferentUser(
      doc.createdBy,
      actor,
      'Pembayaran harus dicatat oleh orang yang berbeda dari penerbit voucher',
      await common.getSegregationOfDuties(site)
    );
    common.assertComplete(required.voucherPayErrors(doc, data), 'Lengkapi data pembayaran');
    ['referenceNumber', 'depositAccount', 'paymentMethod'].forEach((field) => {
      if (data[field]) doc[field] = data[field];
    });
    if (data.paidAt) doc.transactionDate = data.paidAt;
    await common.assertPeriodOpen(doc.transactionDate, site);

    const requests = await PurchasePaymentRequest.find({ _id: { $in: doc.paymentRequests }, site }).session(session);
    const expectedAccount = paymentSourceOf(requests, doc.depositAccount);
    if (expectedAccount && !sameId(expectedAccount, doc.depositAccount)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Rekening sumber PV harus sama dengan rekening pada PR');
    }
    const requestOf = new Map(requests.map((r) => [String(r._id), r]));
    const billIds = doc.items.filter((i) => i.bill).map((i) => idOf(i.bill));
    const bills = await PurchaseBill.find({ _id: { $in: billIds }, site }).session(session);
    const billOf = new Map(bills.map((b) => [String(b._id), b]));
    doc.items.forEach((item) => {
      if (!item.bill) return;
      const bill = billOf.get(String(idOf(item.bill)));
      if (!bill || !BILL_PAYABLE_STATUSES.includes(bill.status) || round(item.amount, 2) > billRemaining(bill)) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          `Faktur ${
            bill ? bill.transactionNumber : ''
          } sudah berubah (lunas, dibatalkan, atau sisanya kurang dari yang dibayar)`
        );
      }
      if (moment(doc.transactionDate).isBefore(bill.transactionDate, 'day')) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          `Tanggal bayar tidak boleh sebelum tanggal faktur ${bill.transactionNumber}`
        );
      }
    });

    const method = doc.paymentMethod
      ? await PaymentMethod.findOne({ _id: idOf(doc.paymentMethod), site }).session(session)
      : null;
    const depositAccount =
      idOf(doc.depositAccount) ||
      idOf(method && method.defaultAccount) ||
      (await common.getMappedAccount(site, 'default_deposit_account'));
    // The cashier enters this on Pay PV; a payment method may provide the initial fee.
    const adminFee = data.adminFee === undefined ? round((method && method.adminFee) || 0, 2) : round(data.adminFee, 2);
    const feeAccount = await resolveAdminFeeAccount(adminFee, idOf(method && method.feeAccount), () =>
      common.getMappedAccount(site, 'admin_fee_expense')
    );
    if (feeAccount) {
      await common.assertAccountInSite(feeAccount, site);
      await assertPostableAccounts([feeAccount]);
    }
    const bankAccount = await getFundingAccount(depositAccount, site, session);
    assertFundingAvailable(
      bankAccount,
      round(doc.totalAmount + adminFee, 2),
      await getDecimalPrecision(site),
      'payment voucher'
    );
    const vendor = await Contact.findOne({ _id: idOf(doc.vendor), site }).session(session);
    const fallbackPayable =
      idOf(vendor.mappingAccount && vendor.mappingAccount.apAccount) ||
      (await common.getMappedAccount(site, 'accounts_payable'));

    const refundCreditAccount = doc.items.some((item) => item.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND)
      ? await common.getMappedAccount(site, 'sales_overpayment')
      : null;
    if (doc.items.some((item) => item.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND) && !refundCreditAccount) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Pemetaan akun Kredit Pelanggan belum diatur');
    }
    if (refundCreditAccount) await assertPostableAccounts([refundCreditAccount], { session });

    const payables = doc.items.map((item) => {
      if (item.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND) {
        return { account: refundCreditAccount, amount: item.amount };
      }
      if (item.kind === PAYMENT_REQUEST_KIND.DP) {
        return { account: idOf(requestOf.get(String(item.paymentRequest)).advanceAccount), amount: item.amount };
      }
      return { account: idOf(billOf.get(String(idOf(item.bill))).payableAccount) || fallbackPayable, amount: item.amount };
    });
    const allAdvance = doc.items.every((i) => i.kind === PAYMENT_REQUEST_KIND.DP);
    const allRefund = doc.items.every((i) => i.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND);
    let paymentLabel = 'Pembayaran pembelian';
    if (allAdvance) paymentLabel = 'Uang muka pembelian';
    if (allRefund) paymentLabel = 'Refund kredit retur penjualan';
    const description = `${paymentLabel} ${doc.transactionNumber} - ${
      vendor.companyName || vendor.displayName || ''
    }`.trim();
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
        sourceType: allAdvance ? JOURNAL_SOURCE.ADVANCE : JOURNAL_SOURCE.PAYMENT,
        sourceId: doc._id,
        tags: doc.tags,
      },
      session,
      actor.id
    );

    // eslint-disable-next-line no-restricted-syntax
    for (const item of doc.items.filter((i) => i.bill)) {
      const bill = billOf.get(String(idOf(item.bill)));
      bill.paidAmount = round(bill.paidAmount + item.amount, 2);
      bill.remainingAmount = billRemaining(bill);
      bill.status = billStatusAfterSettlement(bill);
      bill.updatedBy = actor.id;
      // eslint-disable-next-line no-await-in-loop
      await bill.save({ session });
    }
    const paidAt = new Date();

    Object.assign(doc, {
      depositAccount,
      adminFee,
      journalTransaction: journal._id,
      status: PAYMENT_STATUS.PAID,
      paidAt,
      paidBy: actor.id,
      updatedBy: actor.id,
    });
    await doc.save({ session });
    // eslint-disable-next-line no-restricted-syntax
    for (const request of requests.filter((r) => r.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND)) {
      // eslint-disable-next-line no-await-in-loop
      await refundFlow.payRefund(request, doc, site, actor.id, session, await getDecimalPrecision(site));
    }
    // a request is PAID when every voucher of it (one per vendor) is paid
    await syncRequests(requests, actor.id, session);
    // a DP request has no bill: its order leaves "menunggu uang muka" when the DP is paid
    await orderService.refreshOrderStatus(
      [...bills.flatMap((b) => b.purchaseOrders), ...requests.map((r) => idOf(r.purchaseOrder))],
      site,
      session
    );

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

/** Void a voucher inside an existing transaction; paid vouchers reverse their journals. */
const voidPurchasePaymentInSession = async (paymentId, reason, site, userId, session) => {
  const doc = await getPurchasePaymentById(paymentId, site, { session });
  common.assertStatus(doc, PAYMENT_VOIDABLE_STATUSES, 'Payment voucher sudah dibatalkan');
  const requests = await PurchasePaymentRequest.find({ _id: { $in: doc.paymentRequests }, site }).session(session);
  const paidAdvanceBlock = paidAdvanceVoucherBlockReason(doc, requests);
  if (paidAdvanceBlock) throw new ApiError(httpStatus.BAD_REQUEST, paidAdvanceBlock);

  let orderIds = [];
  if (doc.status === PAYMENT_STATUS.PAID) {
    const used = requests.find((r) => r.kind === PAYMENT_REQUEST_KIND.DP && r.advanceAppliedAmount > 0);
    if (used) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Uang muka ${used.transactionNumber} sudah dipakai pada faktur. Batalkan alokasinya terlebih dahulu`
      );
    }
    await common.assertPeriodOpen(doc.transactionDate, site);
    await journalService.voidJournalTransaction(doc.journalTransaction, userId, { session, bypassSourceBlock: true });
    const bills = await PurchaseBill.find({
      _id: { $in: doc.items.filter((i) => i.bill).map((i) => idOf(i.bill)) },
      site,
    }).session(session);
    const billOf = new Map(bills.map((b) => [String(b._id), b]));
    // eslint-disable-next-line no-restricted-syntax
    for (const item of doc.items.filter((i) => i.bill)) {
      const bill = billOf.get(String(idOf(item.bill)));
      bill.paidAmount = Math.max(0, round(bill.paidAmount - item.amount, 2));
      bill.remainingAmount = billRemaining(bill);
      bill.status = billStatusAfterSettlement(bill);
      bill.updatedBy = userId;
      // eslint-disable-next-line no-await-in-loop
      await bill.save({ session });
    }
    orderIds = bills.flatMap((b) => b.purchaseOrders);
  }
  doc.status = PAYMENT_STATUS.VOID;
  doc.voidReason = reason;
  doc.updatedBy = userId;
  await doc.save({ session });
  await releaseVoucherRequests(doc, site, userId, session);
  await orderService.refreshOrderStatus([...orderIds, ...requests.map((r) => idOf(r.purchaseOrder))], site, session);

  return doc;
};

const voidPurchasePayment = async (paymentId, reason, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await voidPurchasePaymentInSession(paymentId, reason, site, userId, session);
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

/** Add proof of payment (or other files) to a voucher that is not void. */
const addPurchasePaymentAttachments = async (paymentId, files, site) => {
  const doc = await getPurchasePaymentById(paymentId, site);
  if (doc.status === PAYMENT_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Lampiran tidak bisa ditambahkan pada voucher yang dibatalkan');
  }
  return common.addAttachments(doc, files, site);
};

module.exports = {
  toView,
  getPurchasePaymentById,
  createPurchasePayment,
  createPurchasePaymentsByVendor,
  getPurchasePayments,
  updatePurchasePayment,
  submitPurchasePayment,
  approvePurchasePayment,
  rejectPurchasePayment,
  issuePurchasePayment,
  payPurchasePayment,
  voidPurchasePayment,
  voidPurchasePaymentInSession,
  addPurchasePaymentAttachments,
};
