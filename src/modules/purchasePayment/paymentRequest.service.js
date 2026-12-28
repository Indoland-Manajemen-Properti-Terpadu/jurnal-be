const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { periodFilter, resolvePeriod } = require('../purchase/purchase.period');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const activity = require('../purchaseActivity/purchaseActivity.service');
const { ACTIVITY_ACTION, ACTIVITY_DOC_TYPE } = require('../purchaseActivity/purchaseActivity.constant');
const { round } = require('../../utils/math');
const { PurchasePaymentRequest } = require('./paymentRequest.model');
const { PurchasePayment } = require('./purchasePayment.model');
const {
  PAYMENT_REQUEST_STATUS,
  PAYMENT_REQUEST_STATUS_LABEL,
  PAYMENT_REQUEST_KIND,
  PAYMENT_REQUEST_KIND_LABEL,
  PAYMENT_REQUEST_EDITABLE_STATUSES,
  PAYMENT_REQUEST_OPEN_STATUSES,
  PAYMENT_REQUEST_AMOUNT_HOLD_STATUSES,
  PAYMENT_REQUEST_CANCELLABLE_STATUSES,
} = require('./paymentRequest.constant');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { BILL_PAYABLE_STATUSES, BILL_STATUS } = require('../purchaseBill/purchaseBill.constant');
const { isExpenseOnlyRecipient } = require('./paymentRequest.create');
const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { advanceLinesOf } = require('../purchaseOrder/purchaseOrder.advance');
const { cancellationBlockReason } = require('../purchaseOrder/purchaseOrder.advanceCancellation.rules');
const { PO_ADVANCE_STATUSES } = require('../purchaseOrder/purchaseOrder.constant');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const engine = require('../approval/approval.engine');
const approvalService = require('../approval/approval.service');
const common = require('../purchase/purchase.common');
const { queryList } = require('../purchase/purchase.listQuery');
const { countStatus, summarizePurchaseList } = require('../purchase/purchase.listSummary');
const required = require('../purchase/purchase.required');
const { refsOf, pick } = require('../purchase/purchase.refs');
const { Contact } = require('../contact/contact.model');
const MediasModule = require('../medias');
const { vendorTotalsOf, vendorsOf, sourceStageOfBill } = require('./paymentRequest.vouchers');
const { vendorOptionsOf } = require('./paymentRequest.vendorOptions');
const { getDecimalPrecision } = require('../setting/setting.service');
const { SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const { paymentStagesForLines, paymentStagesForOrder, mergePaymentStages } = require('../purchase/paymentStage');
const funding = require('./paymentRequest.funding');
const refundFlow = require('../saleReturn/saleReturn.refundFlow');

const APPROVAL_KEY = 'PURCHASE_PAYMENT';
const SORTABLE = ['transactionDate', 'dueDate', 'createdAt', 'transactionNumber', 'amount'];

const idOf = (value) => (value && value._id ? value._id : value) || null;
const toObjectId = (value) => new mongoose.Types.ObjectId(String(idOf(value)));

const getPaymentRequestById = async (requestId, site, { session } = {}) => {
  const doc = await PurchasePaymentRequest.findOne({ _id: requestId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Payment request tidak ditemukan');
  return doc;
};

const labels = (doc) => ({
  statusLabel: PAYMENT_REQUEST_STATUS_LABEL[doc.status],
  kindLabel: PAYMENT_REQUEST_KIND_LABEL[doc.kind],
});

/** Numbers of the order, bills and voucher of several requests, by request id. */
const linksOf = async (requests, site) => {
  const billIds = requests.flatMap((r) => (r.items || []).map((i) => i.bill));
  const [orders, bills, vouchers, vendorDocs, billStageDocs, saleReturns] = await Promise.all([
    refsOf(
      'PurchaseOrder',
      requests.map((r) => r.purchaseOrder),
      site
    ),
    refsOf('PurchaseBill', billIds, site),
    refsOf(
      'PurchasePayment',
      requests.flatMap((r) => [r.paymentVoucher, ...(r.paymentVouchers || []), ...(r.items || []).map((i) => i.voucher)]),
      site
    ),
    Contact.find({ _id: { $in: requests.flatMap((r) => vendorsOf(r)) }, site })
      .setOptions({ autopopulate: false })
      .select('displayName bankAccounts')
      .lean(),
    PurchaseBill.find({ _id: { $in: billIds.map(idOf) }, site })
      .setOptions({ autopopulate: false })
      .select('items.purchaseOrder items.purchaseOrderItem')
      .lean(),
    refsOf(
      'SaleReturn',
      requests.map((r) => r.saleReturn),
      site
    ),
  ]);
  const stageOrders = await PurchaseOrder.find({
    _id: {
      $in: [
        ...billStageDocs.flatMap((bill) => (bill.items || []).map((item) => item.purchaseOrder)),
        ...requests.map((request) => request.purchaseOrder),
      ].filter(Boolean),
    },
    site,
  })
    .setOptions({ autopopulate: false })
    .select('transactionNumber termSnapshot.periodUnit items._id items.schedule')
    .lean();
  const orderById = new Map(stageOrders.map((order) => [String(order._id), order]));
  const billStageById = new Map(billStageDocs.map((bill) => [String(bill._id), sourceStageOfBill(bill, orderById)]));
  const billOrderRefsById = new Map(
    billStageDocs.map((bill) => [
      String(bill._id),
      [...new Set((bill.items || []).map((item) => String(idOf(item.purchaseOrder) || '')).filter(Boolean))]
        .map((id) => orderById.get(id))
        .filter(Boolean)
        .map((order) => ({ id: String(order._id), transactionNumber: order.transactionNumber })),
    ])
  );
  const billPaymentStagesById = new Map(
    billStageDocs.map((bill) => [String(bill._id), paymentStagesForLines(bill.items, orderById)])
  );
  const vendorName = new Map(vendorDocs.map((v) => [String(v._id), v.displayName]));
  const vendorBanks = new Map(vendorDocs.map((v) => [String(v._id), v.bankAccounts || []]));
  return new Map(
    requests.map((r) => [
      String(r._id),
      {
        purchaseOrderRef: pick(orders, r.purchaseOrder),
        saleReturnRef: pick(saleReturns, r.saleReturn),
        paymentVoucherRef: pick(vouchers, r.paymentVoucher),
        paymentStages:
          r.kind === PAYMENT_REQUEST_KIND.DP
            ? paymentStagesForOrder(orderById.get(String(idOf(r.purchaseOrder))), [SCHEDULE_KIND.ADVANCE])
            : mergePaymentStages(
                (r.items || []).flatMap((item) => billPaymentStagesById.get(String(idOf(item.bill))) || [])
              ),
        itemRefs: (r.items || []).map((i) => ({
          bill: pick(bills, i.bill),
          purchaseOrderRefs: billOrderRefsById.get(String(idOf(i.bill))) || [],
          // ADVANCE marks a faktur DP even though the PR itself is correctly a SETTLEMENT.
          sourceStage: billStageById.get(String(idOf(i.bill))) || null,
          paymentStages: billPaymentStagesById.get(String(idOf(i.bill))) || [],
          amount: i.amount,
          vendor: idOf(i.vendor) ? String(idOf(i.vendor)) : null,
          voucher: pick(vouchers, i.voucher),
        })),
        // the vendors and what each is paid; one payment voucher per vendor
        isMultiVendor: vendorsOf(r).length > 1,
        vendorBankAccounts: vendorsOf(r).map((vendor) => ({
          vendor,
          vendorName: vendorName.get(vendor) || '',
          bankAccounts:
            r.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND
              ? [r.recipientBank].filter(Boolean)
              : vendorBanks.get(vendor) || [],
        })),
        vendorTotals: vendorTotalsOf(r).map((row) => ({
          vendor: row.vendor,
          vendorName: vendorName.get(row.vendor) || '',
          amount: row.amount,
          billCount: row.billCount,
          voucher: row.voucher ? pick(vouchers, row.voucher) : null,
        })),
        paymentVoucherRefs: (r.paymentVouchers || []).map((v) => pick(vouchers, v)),
      },
    ])
  );
};

const toView = async (doc, actor, site, options = {}) => ({
  ...(await common.withApprovalView(doc, actor, site)),
  ...labels(doc),
  ...(await linksOf([doc], site)).get(String(doc._id)),
  ...(await funding.getFundingView(doc, site, options)),
});

/** Amount other open requests already hold of each bill. */
const heldByBill = async (site, billIds, excludeId, session) => {
  const ids = billIds.map(toObjectId);
  const match = {
    site: toObjectId(site),
    deleted: false,
    kind: PAYMENT_REQUEST_KIND.SETTLEMENT,
    status: { $in: PAYMENT_REQUEST_AMOUNT_HOLD_STATUSES },
    'items.bill': { $in: ids },
  };
  if (excludeId) match._id = { $ne: toObjectId(excludeId) };
  const rows = await PurchasePaymentRequest.aggregate([
    { $match: match },
    { $unwind: '$items' },
    { $match: { 'items.bill': { $in: ids } } },
    { $group: { _id: '$items.bill', amount: { $sum: '$items.amount' } } },
  ]).session(session || null);
  return new Map(rows.map((r) => [String(r._id), r.amount]));
};

/** Vendors with payable bills, separated by advance invoices and other invoices. */
const getVendorOptions = async (site, source) => {
  const [bills, precision] = await Promise.all([
    PurchaseBill.find({ site, status: { $in: BILL_PAYABLE_STATUSES }, remainingAmount: { $gt: 0 } })
      .setOptions({ autopopulate: false })
      .select('vendor remainingAmount items.purchaseOrder items.purchaseOrderItem')
      .lean(),
    getDecimalPrecision(site),
  ]);
  const orderIds = [
    ...new Set(
      bills
        .flatMap((bill) => (bill.items || []).map((item) => item.purchaseOrder))
        .filter(Boolean)
        .map(String)
    ),
  ];
  const vendorIds = [...new Set(bills.map((bill) => String(idOf(bill.vendor))))];
  const [orders, vendors, held] = await Promise.all([
    PurchaseOrder.find({ _id: { $in: orderIds }, site })
      .setOptions({ autopopulate: false })
      .select('items._id items.schedule')
      .lean(),
    Contact.find({ _id: { $in: vendorIds }, site })
      .setOptions({ autopopulate: false })
      .select('displayName companyName')
      .lean(),
    bills.length
      ? heldByBill(
          site,
          bills.map((bill) => bill._id)
        )
      : new Map(),
  ]);
  const orderById = new Map(orders.map((order) => [String(order._id), order]));
  const vendorNames = new Map(vendors.map((vendor) => [String(vendor._id), vendor.displayName || vendor.companyName || '']));
  return {
    source,
    precision,
    vendors: vendorOptionsOf({ bills, held, orders: orderById, vendorNames, source, precision }),
  };
};

/**
 * Check the bills of a settlement: verified, of the vendors chosen (any number of vendors), and each amount fits what
 * is left of the bill after other open requests. Amounts default to what is left. A planned transfer cannot precede
 * any selected invoice, comparing calendar dates in Jakarta.
 * @returns {Promise<{items: Array, amount: number, dueDate: Date, vendor, vendors: Array}>}
 */
const prepareSettlement = async ({ items, vendors, paymentSchedule, site, excludeId, session }) => {
  const billIds = items.map((i) => String(i.bill));
  if (new Set(billIds).size !== billIds.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Faktur tidak boleh dobel');
  const bills = await PurchaseBill.find({ _id: { $in: billIds }, site }).session(session || null);
  const billOf = new Map(bills.map((b) => [String(b._id), b]));
  const held = await heldByBill(site, billIds, excludeId, session);
  // the vendors chosen on the form (a request may pay several); without them, those of the bills
  const chosen = (vendors || []).map(String);

  const prepared = items.map((item) => {
    const bill = billOf.get(String(item.bill));
    if (!bill) throw new ApiError(httpStatus.NOT_FOUND, 'Faktur vendor tidak ditemukan');
    if (chosen.length > 0 && !chosen.includes(String(idOf(bill.vendor)))) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Faktur ${bill.transactionNumber} bukan milik vendor yang dipilih`);
    }
    if (!BILL_PAYABLE_STATUSES.includes(bill.status)) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Faktur ${bill.transactionNumber} belum diverifikasi atau sudah lunas`);
    }
    if (required.isDayBefore(paymentSchedule, bill.transactionDate)) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Jadwal transfer tidak boleh sebelum tanggal faktur ${bill.transactionNumber}`
      );
    }
    const free = round(bill.remainingAmount - (held.get(String(bill._id)) || 0), 2);
    const amount = round(item.amount ?? free, 2);
    if (!(amount > 0) || amount > free) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Jumlah untuk faktur ${bill.transactionNumber} harus lebih dari 0 dan tidak melebihi sisa yang belum diajukan (${free})`
      );
    }
    return { bill: bill._id, amount, vendor: idOf(bill.vendor), dueDate: bill.dueDate, type: bill.type };
  });
  const usedVendors = [...new Set(prepared.map((p) => String(p.vendor)))];
  const missing = chosen.filter((v) => !usedVendors.includes(v));
  if (missing.length > 0) {
    const names = await Contact.find({ _id: { $in: missing }, site })
      .setOptions({ autopopulate: false })
      .select('displayName')
      .lean();
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Pilih minimal satu faktur untuk vendor ${names.map((n) => n.displayName).join(', ') || 'yang dipilih'}`
    );
  }
  const dueDates = prepared.map((p) => new Date(p.dueDate).getTime());
  return {
    vendor: prepared.length ? prepared[0].vendor : null,
    vendors: usedVendors,
    expenseOnlyRecipients: usedVendors.filter((vendorId) => isExpenseOnlyRecipient(vendorId, prepared)),
    items: prepared.map(({ bill, amount, vendor }) => ({ bill, amount, vendor })),
    amount: round(
      prepared.reduce((sum, p) => sum + p.amount, 0),
      2
    ),
    dueDate: dueDates.length ? new Date(Math.min(...dueDates)) : null,
  };
};

/**
 * Check the down payment of an order: its term has an advance, and the amount fits what is left of the order's
 * down payment after other requests (default: all of it).
 */
/**
 * A partial DP with progress terms is billed as a faktur DP and paid like any bill, so a DP request is refused with
 * what to do instead: the faktur DP to settle, or to record it first.
 */
const billedAdvanceError = async (order, dpLines, site, session) => {
  const bills = await PurchaseBill.find({
    site,
    status: { $ne: BILL_STATUS.VOID },
    items: { $elemMatch: { purchaseOrder: order._id, purchaseOrderItem: { $in: dpLines.map((l) => l._id) } } },
  })
    .setOptions({ autopopulate: false })
    .select('transactionNumber status')
    .session(session || null)
    .lean();
  const numbersOf = (statuses) =>
    bills
      .filter((b) => statuses.includes(b.status))
      .map((b) => b.transactionNumber)
      .join(', ');
  const payable = numbersOf(BILL_PAYABLE_STATUSES);
  const draft = numbersOf([BILL_STATUS.DRAFT]);
  const prefix = 'DP PO/SPK ini ditagih lewat faktur DP';
  let message;
  if (payable) {
    message = `${prefix} ${payable}: ajukan payment request jenis pelunasan (SETTLEMENT) untuk faktur itu, bukan payment request DP`;
  } else if (draft) {
    message = `${prefix} ${draft} yang belum diverifikasi: verifikasi faktur itu, lalu ajukan payment request jenis pelunasan (SETTLEMENT)`;
  } else if (bills.length > 0) {
    message = `${prefix} ${numbersOf([BILL_STATUS.PAID])} yang sudah lunas`;
  } else {
    message = `${prefix}: catat faktur DP dari PO/SPK dulu, verifikasi, lalu ajukan payment request jenis pelunasan (SETTLEMENT) untuk faktur itu`;
  }
  return new ApiError(httpStatus.BAD_REQUEST, message);
};

const prepareAdvance = async ({ purchaseOrder, amount, site, excludeId, session }) => {
  const order = await PurchaseOrder.findOne({ _id: purchaseOrder, site }).session(session || null);
  if (!order) throw new ApiError(httpStatus.NOT_FOUND, 'PO/SPK tidak ditemukan');
  common.assertStatus(
    order,
    PO_ADVANCE_STATUSES,
    'Uang muka hanya bisa diajukan untuk PO/SPK yang masih berjalan (belum selesai, ditutup, atau dibatalkan)'
  );
  if (!(order.advanceAmount > 0)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Termin PO/SPK ini tidak memakai uang muka (DP/CBD)');
  }
  const dpLines = advanceLinesOf(order);
  if (dpLines.length > 0) throw await billedAdvanceError(order, dpLines, site, session);
  if (!excludeId) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `DP ${order.transactionNumber} wajib dicatat sebagai faktur terlebih dahulu. PO/SPK lama perlu dikonversi sebelum membuat payment request baru`
    );
  }
  const others = await PurchasePaymentRequest.find({
    site,
    purchaseOrder: order._id,
    kind: PAYMENT_REQUEST_KIND.DP,
    status: { $in: [...PAYMENT_REQUEST_OPEN_STATUSES, PAYMENT_REQUEST_STATUS.PAID] },
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  }).session(session || null);
  const free = round(order.advanceAmount - others.reduce((sum, r) => sum + r.amount, 0), 2);
  const value = round(amount ?? free, 2);
  if (!(value > 0) || value > free) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Jumlah uang muka harus lebih dari 0 dan tidak melebihi sisa DP PO/SPK (${free})`
    );
  }
  return { vendor: idOf(order.vendor), vendors: [idOf(order.vendor)], purchaseOrder: order._id, items: [], amount: value };
};

const prepare = (kind, data, site, excludeId, session) =>
  kind === PAYMENT_REQUEST_KIND.DP
    ? prepareAdvance({ purchaseOrder: data.purchaseOrder, amount: data.amount, site, excludeId, session })
    : prepareSettlement({
        items: data.items || [],
        vendors: data.vendors,
        paymentSchedule: data.paymentSchedule,
        site,
        excludeId,
        session,
      });

/** The account a down payment is posted to: the one chosen, else the `purchase_advance_payment` mapping. */
const resolveAdvanceAccount = async (account, site) => {
  if (!account) return common.getMappedAccount(site, 'purchase_advance_payment');
  await common.assertAccountInSite(account, site);
  await assertPostableAccounts([account]);
  return account;
};

/** Accounting asks to pay a down payment of an order or one or more bills of a vendor (DRAFT). */
const createPaymentRequest = async (data, site, userId, files = []) => {
  if (data.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Refund retur diajukan dari halaman retur penjualan');
  }
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const prepared = await prepare(data.kind, data, site, null, session);
    // eslint-disable-next-line no-restricted-syntax
    for (const vendorId of prepared.vendors) {
      // eslint-disable-next-line no-await-in-loop
      if (prepared.expenseOnlyRecipients?.includes(String(vendorId))) {
        // eslint-disable-next-line no-await-in-loop
        const exists = await Contact.exists({ _id: vendorId, site, deleted: false });
        if (!exists) throw new ApiError(httpStatus.NOT_FOUND, 'Penerima tidak ditemukan');
      } else {
        // eslint-disable-next-line no-await-in-loop
        await common.getSupplier(vendorId, site);
      }
    }
    const advanceAccount =
      data.kind === PAYMENT_REQUEST_KIND.DP ? await resolveAdvanceAccount(data.advanceAccount, site) : null;
    if (data.fundingTransferJournals && !data.depositAccount) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Pilih rekening sumber sebelum menautkan jurnal transfer');
    }
    if (data.depositAccount) await funding.getFundingAccount(data.depositAccount, site, session);
    const fundingTransfers = await funding.resolveFundingTransfers(
      data.fundingTransferJournals || [],
      data.depositAccount,
      site,
      session
    );
    const transactionNumber = await generatePurchaseNumber(site, 'paymentRequest', { session });
    const attachments = files.length
      ? (await MediasModule.service.uploadFiles(files, site, session)).map((media) => media._id)
      : [];
    const [doc] = await PurchasePaymentRequest.create(
      [
        {
          site,
          transactionNumber,
          transactionDate: data.transactionDate,
          kind: data.kind,
          ...prepared,
          dueDate: data.dueDate || prepared.dueDate || data.transactionDate,
          paymentSchedule: data.paymentSchedule || null,
          depositAccount: data.depositAccount || null,
          fundingTransfers,
          advanceAccount,
          memo: data.memo,
          attachments,
          status: PAYMENT_REQUEST_STATUS.DRAFT,
          createdBy: userId,
          updatedBy: userId,
        },
      ],
      { session }
    );
    await activity.record(
      {
        site,
        documentType: ACTIVITY_DOC_TYPE.PAYMENT_REQUEST,
        document: doc,
        action: ACTIVITY_ACTION.CREATE,
        actor: userId,
      },
      { session }
    );
    await session.commitTransaction();
    logger.info('Payment request dibuat', { id: doc.id, transactionNumber, kind: doc.kind, amount: doc.amount });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** List requests. `ready` lists the approved ones a voucher can pay. */
const getPaymentRequests = async (site, query = {}, options = {}) => {
  const scope = { site };
  if (query.kind) scope.kind = query.kind;
  if (query.vendor) scope.$or = [{ vendor: query.vendor }, { vendors: query.vendor }];
  if (query.purchaseOrder) scope.purchaseOrder = query.purchaseOrder;
  if (query.bill) scope['items.bill'] = query.bill;
  Object.assign(scope, periodFilter(query));
  const filter = { ...scope };
  if (query.search) Object.assign(filter, common.numberSearch(query.search));
  if (query.status) filter.status = { $in: [].concat(query.status) };
  if (query.ready) filter.status = PAYMENT_REQUEST_STATUS.APPROVED;
  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const sortBy = `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`;
  const metrics = {
    pendingApproval: countStatus(PAYMENT_REQUEST_STATUS.PENDING_APPROVAL),
    waitingVoucher: countStatus(PAYMENT_REQUEST_STATUS.APPROVED),
    waitingPayment: countStatus(PAYMENT_REQUEST_STATUS.PROCESSED),
  };
  const [result, summary] = await Promise.all([
    queryList(
      PurchasePaymentRequest,
      filter,
      {
        sortBy,
        page: query.page,
        limit: query.limit,
        // vendor, department, products and units as objects, like the detail
        autopopulate: true,
      },
      options.all
    ),
    summarizePurchaseList(PurchasePaymentRequest, filter, metrics),
  ]);
  const links = await linksOf(result.results, site);
  result.results = result.results.map((doc) => ({ ...doc.toJSON(), ...labels(doc), ...links.get(String(doc._id)) }));
  return { ...result, summary, period: resolvePeriod(query) };
};

/** Change a draft or rejected request. */
const updatePaymentRequest = async (requestId, data, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPaymentRequestById(requestId, site, { session });
    if (doc.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Pengajuan refund retur tidak dapat diubah; batalkan dan ajukan kembali');
    }
    common.assertStatus(doc, PAYMENT_REQUEST_EDITABLE_STATUSES, 'Hanya payment request draf atau ditolak yang bisa diubah');
    const prepared = await prepare(
      doc.kind,
      {
        purchaseOrder: doc.purchaseOrder,
        amount: data.amount ?? doc.amount,
        items: data.items || doc.items.map((i) => ({ bill: idOf(i.bill), amount: i.amount })),
        vendors: data.vendors,
        paymentSchedule: data.paymentSchedule || doc.paymentSchedule,
      },
      site,
      doc._id,
      session
    );
    const depositAccount = data.depositAccount || doc.depositAccount;
    if (data.depositAccount) await funding.getFundingAccount(data.depositAccount, site, session);
    const journalIds =
      data.fundingTransferJournals ||
      (data.depositAccount && String(data.depositAccount) !== String(doc.depositAccount)
        ? []
        : (doc.fundingTransfers || []).map((row) => row.journal));
    const fundingTransfers = await funding.resolveFundingTransfers(journalIds, depositAccount, site, session);
    Object.assign(doc, {
      items: prepared.items,
      vendor: prepared.vendor || doc.vendor,
      vendors: prepared.vendors,
      amount: prepared.amount,
      transactionDate: data.transactionDate || doc.transactionDate,
      dueDate: data.dueDate || prepared.dueDate || doc.dueDate,
      paymentSchedule: data.paymentSchedule || doc.paymentSchedule,
      depositAccount,
      fundingTransfers,
      memo: data.memo ?? doc.memo,
      updatedBy: userId,
    });
    if (doc.kind === PAYMENT_REQUEST_KIND.DP && data.advanceAccount !== undefined) {
      doc.advanceAccount = await resolveAdvanceAccount(data.advanceAccount, site);
    }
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

/** Send a draft or rejected request to approval; its bills or order are checked again. */
const submitPaymentRequest = async (requestId, site, userId) => {
  const doc = await getPaymentRequestById(requestId, site);
  if (doc.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pengajuan refund retur sudah diajukan saat dibuat');
  }
  common.assertStatus(doc, PAYMENT_REQUEST_EDITABLE_STATUSES, 'Hanya payment request draf atau ditolak yang bisa diajukan');
  if (!doc.paymentSchedule || !doc.depositAccount) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Isi jadwal pembayaran dan rekening Dibayarkan dari sebelum mengajukan PR');
  }
  const sourceAccount = await funding.getFundingAccount(doc.depositAccount, site);
  const fundingAtSubmit = funding.assertFundingAvailable(sourceAccount, doc.amount, await getDecimalPrecision(site));
  doc.fundingTransfers = await funding.resolveFundingTransfers(
    (doc.fundingTransfers || []).map((row) => row.journal),
    doc.depositAccount,
    site
  );
  common.assertComplete(
    required.paymentRequestSubmitErrors(doc, { isAdvance: doc.kind === PAYMENT_REQUEST_KIND.DP }),
    'Lengkapi payment request sebelum diajukan'
  );
  await prepare(
    doc.kind,
    {
      purchaseOrder: doc.purchaseOrder,
      amount: doc.amount,
      items: doc.items.map((i) => ({ bill: idOf(i.bill), amount: i.amount })),
      vendors: vendorsOf(doc),
      paymentSchedule: doc.paymentSchedule,
    },
    site,
    doc._id
  );
  const vendorIds = vendorsOf(doc);
  const vendorDocs = await Contact.find({ _id: { $in: vendorIds }, site })
    .setOptions({ autopopulate: false })
    .select('displayName bankAccounts')
    .lean();
  const vendorOf = new Map(vendorDocs.map((vendor) => [String(vendor._id), vendor]));
  const bankErrors = vendorIds.flatMap((id) =>
    required.vendorBankErrors(vendorOf.get(id)).map((error) => ({
      ...error,
      message: `${vendorOf.get(id)?.displayName || 'Vendor'}: ${error.message}`,
    }))
  );
  common.assertComplete(bankErrors, 'Lengkapi rekening vendor sebelum payment request diajukan');
  engine.submitForApproval(doc, await approvalService.getPlanFor(site, APPROVAL_KEY, doc.amount));
  doc.fundingBalanceAtSubmit = fundingAtSubmit.balance;
  doc.status = PAYMENT_REQUEST_STATUS.PENDING_APPROVAL;
  doc.updatedBy = userId;
  await doc.save();
  await activity.record({
    site,
    documentType: ACTIVITY_DOC_TYPE.PAYMENT_REQUEST,
    document: doc,
    action: ACTIVITY_ACTION.SUBMIT,
    actor: userId,
    totalLevels: (doc.approvalPlan || []).length || null,
  });
  logger.info('Payment request diajukan', { id: doc.id, transactionNumber: doc.transactionNumber });
  return doc;
};

/** Approve the waiting level; after the last level the cashier can pay it. */
const approvePaymentRequest = async (requestId, site, actor, note) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  let doc;
  let isLast;
  try {
    doc = await getPaymentRequestById(requestId, site, { session });
    common.assertStatus(doc, [PAYMENT_REQUEST_STATUS.PENDING_APPROVAL], 'Payment request tidak sedang menunggu persetujuan');
    isLast = engine.recordApproval(doc, actor, note, { segregation: await common.getSegregationOfDuties(site) });
    if (isLast && doc.depositAccount) {
      const sourceAccount = await funding.getFundingAccount(doc.depositAccount, site, session);
      funding.assertFundingAvailable(sourceAccount, doc.amount, await getDecimalPrecision(site));
    }
    if (isLast) {
      doc.status = PAYMENT_REQUEST_STATUS.APPROVED;
      doc.approvedAt = new Date();
      if (doc.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND) {
        await refundFlow.approveRefund(doc, site, actor.id, session);
      }
    }
    doc.updatedBy = actor.id;
    await doc.save({ session });
    await activity.recordApproval(
      {
        site,
        documentType: ACTIVITY_DOC_TYPE.PAYMENT_REQUEST,
        document: doc,
        action: ACTIVITY_ACTION.APPROVE,
        actor,
        note,
      },
      { session }
    );
    await session.commitTransaction();
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
  logger.info('Payment request disetujui', { id: doc.id, by: actor.id, final: isLast });
  return doc;
};

/** Reject the request; it goes back to accounting. */
const rejectPaymentRequest = async (requestId, site, actor, reason) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  let doc;
  try {
    doc = await getPaymentRequestById(requestId, site, { session });
    common.assertStatus(doc, [PAYMENT_REQUEST_STATUS.PENDING_APPROVAL], 'Payment request tidak sedang menunggu persetujuan');
    const rejectionMeta = activity.rejectionMeta(doc, actor);
    engine.recordRejection(doc, actor, reason, { segregation: await common.getSegregationOfDuties(site) });
    doc.status = PAYMENT_REQUEST_STATUS.REJECTED;
    doc.updatedBy = actor.id;
    if (doc.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND) {
      await refundFlow.releaseRefund(doc, site, actor.id, session, await getDecimalPrecision(site));
    }
    await doc.save({ session });
    await activity.record(
      {
        site,
        documentType: ACTIVITY_DOC_TYPE.PAYMENT_REQUEST,
        document: doc,
        action: ACTIVITY_ACTION.REJECT,
        actor,
        note: reason,
        ...rejectionMeta,
      },
      { session }
    );
    await session.commitTransaction();
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
  logger.info('Payment request ditolak', { id: doc.id, by: actor.id });
  return doc;
};

/** Cancel a request no voucher holds. */
const cancelPaymentRequest = async (requestId, reason, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPaymentRequestById(requestId, site, { session });
    common.assertStatus(
      doc,
      PAYMENT_REQUEST_CANCELLABLE_STATUSES,
      'Payment request yang sudah diterbitkan payment voucher-nya tidak bisa dibatalkan'
    );
    if (doc.paymentVoucher || (doc.paymentVouchers || []).length > 0) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Payment request sudah punya payment voucher untuk sebagian vendornya. Batalkan voucher itu terlebih dahulu'
      );
    }
    if (doc.kind === PAYMENT_REQUEST_KIND.DP) {
      const order = await PurchaseOrder.findOne({ _id: doc.purchaseOrder, site }).session(session);
      if (!order) throw new ApiError(httpStatus.NOT_FOUND, 'PO/SPK payment request DP tidak ditemukan');
      await PurchaseOrder.updateOne({ _id: order._id, site }, { $set: { updatedBy: userId } }, { session });
      const hasBill = await PurchaseBill.exists({ site, 'items.purchaseOrder': order._id }).session(session);
      const paidVoucher = await PurchasePayment.exists({
        site,
        paymentRequests: doc._id,
        paidAt: { $exists: true, $ne: null },
      }).session(session);
      const blocked = cancellationBlockReason({ request: doc, order, hasBill: !!hasBill, wasPaid: !!paidVoucher });
      if (blocked) throw new ApiError(httpStatus.BAD_REQUEST, blocked);
    }
    doc.status = PAYMENT_REQUEST_STATUS.CANCELLED;
    doc.approvalStage = null;
    doc.cancelReason = reason;
    doc.updatedBy = userId;
    await doc.save({ session });
    if (doc.kind === PAYMENT_REQUEST_KIND.SALE_RETURN_REFUND) {
      await refundFlow.releaseRefund(doc, site, userId, session, await getDecimalPrecision(site));
    }
    await activity.record(
      {
        site,
        documentType: ACTIVITY_DOC_TYPE.PAYMENT_REQUEST,
        document: doc,
        action: ACTIVITY_ACTION.CANCEL,
        actor: userId,
        note: reason,
      },
      { session }
    );
    await session.commitTransaction();
    logger.info('Payment request dibatalkan', { id: doc.id, by: userId });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const addPaymentRequestAttachments = async (requestId, files, site) => {
  const doc = await getPaymentRequestById(requestId, site);
  if (doc.status === PAYMENT_REQUEST_STATUS.CANCELLED) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Lampiran tidak bisa ditambahkan pada payment request yang dibatalkan');
  }
  return common.addAttachments(doc, files, site);
};

module.exports = {
  toView,
  getPaymentRequestById,
  getFundingOptions: funding.getFundingOptions,
  createPaymentRequest,
  getPaymentRequests,
  getVendorOptions,
  updatePaymentRequest,
  submitPaymentRequest,
  approvePaymentRequest,
  rejectPaymentRequest,
  cancelPaymentRequest,
  addPaymentRequestAttachments,
};
