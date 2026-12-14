const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { CashAdvance } = require('./cashAdvance.model');
const { CASH_ADVANCE_STATUS: STATUS } = require('./cashAdvance.constant');
const calc = require('./cashAdvance.calc');
const { Contact } = require('../contact/contact.model');
const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
const { PurchasePaymentRequest } = require('../purchasePayment/paymentRequest.model');
const {
  PAYMENT_REQUEST_KIND,
  PAYMENT_REQUEST_STATUS,
  PAYMENT_REQUEST_AMOUNT_HOLD_STATUSES,
} = require('../purchasePayment/paymentRequest.constant');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const common = require('../purchase/purchase.common');
const funding = require('../purchasePayment/paymentRequest.funding');
const journalService = require('../journal/journal.service');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const { rightsOf, isUnrestricted } = require('../../utils/permissionRights');
const { MENU } = require('../../constant/roles');
const { JOURNAL_SOURCE } = require('../purchase/purchase.constant');
const { verificationPermissions } = require('./cashAdvance.permissions');

const idOf = (value) => (value && value._id ? value._id : value) || null;
const sameId = (left, right) => Boolean(left && right && String(idOf(left)) === String(idOf(right)));
const round2 = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
const OPEN_PR_STATUSES = [
  PAYMENT_REQUEST_STATUS.DRAFT,
  PAYMENT_REQUEST_STATUS.PENDING_APPROVAL,
  PAYMENT_REQUEST_STATUS.APPROVED,
  PAYMENT_REQUEST_STATUS.PROCESSED,
];

const getById = async (advanceId, site, session) => {
  const query = CashAdvance.findOne({ _id: advanceId, site });
  const doc = await (session ? query.session(session) : query);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Cash Advance tidak ditemukan');
  return doc;
};

const addEvent = (doc, action, actor, note = '', amount = null, reference = null) => {
  doc.history.push({ action, by: idOf(actor), at: new Date(), note, amount, reference });
  // eslint-disable-next-line no-param-reassign
  doc.updatedBy = idOf(actor);
};

const withBalance = (doc) => ({
  ...doc.toJSON(),
  ...calc.balancesOf(doc),
  overdue: calc.isOverdue(doc),
});

const createDraft = async (data, site, actor) => {
  const beneficiary = await Contact.findOne({ _id: data.beneficiary, site, deleted: false }).setOptions({
    autopopulate: false,
  });
  if (!beneficiary) throw new ApiError(httpStatus.BAD_REQUEST, 'Penerima kasbon tidak ditemukan');
  if (new Date(data.dueDate) < new Date(data.transactionDate)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal jatuh tempo tidak boleh sebelum tanggal pengajuan');
  }
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const transactionNumber = await generatePurchaseNumber(site, 'cashAdvance', { session });
    const [doc] = await CashAdvance.create(
      [
        {
          site,
          transactionNumber,
          transactionDate: data.transactionDate,
          dueDate: data.dueDate,
          requester: idOf(actor),
          beneficiary: beneficiary._id,
          purpose: data.purpose,
          requestedAmount: data.requestedAmount,
          status: STATUS.DRAFT,
          attachments: data.attachments || [],
          createdBy: idOf(actor),
          updatedBy: idOf(actor),
          history: [{ action: 'CREATED', by: idOf(actor), note: data.purpose }],
        },
      ],
      { session }
    );
    await session.commitTransaction();
    logger.info('Cash Advance dibuat', { id: doc.id, transactionNumber, amount: doc.requestedAmount });
    return withBalance(doc);
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const canSeeAll = (actor = {}) => isUnrestricted(actor) || Boolean(rightsOf(actor)[MENU.CASH_ADVANCE_APPROVAL]?.read);

const getList = async (site, query = {}, actor = {}) => {
  const filter = { site };
  if (canSeeAll(actor)) {
    if (query.requester) filter.requester = query.requester;
  } else {
    filter.requester = idOf(actor);
  }
  if (query.status) filter.status = { $in: [].concat(query.status) };
  if (query.search)
    filter.transactionNumber = { $regex: String(query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  const result = await CashAdvance.paginate(filter, {
    page: query.page,
    limit: query.limit,
    sortBy: 'transactionDate:desc',
    autopopulate: true,
  });
  return { ...result, results: result.results.map(withBalance) };
};

const getDetail = async (advanceId, site, actor) => {
  const doc = await getById(advanceId, site);
  if (!canSeeAll(actor) && !sameId(doc.requester, actor))
    throw new ApiError(httpStatus.FORBIDDEN, 'Anda hanya dapat melihat Cash Advance sendiri');
  return {
    ...withBalance(doc),
    canEdit: sameId(doc.requester, actor) && [STATUS.DRAFT, STATUS.RETURNED].includes(doc.status),
    canCancel:
      sameId(doc.requester, actor) &&
      [STATUS.DRAFT, STATUS.RETURNED, STATUS.PENDING_VERIFICATION, STATUS.APPROVED].includes(doc.status),
    canVerify: doc.status === STATUS.PENDING_VERIFICATION && verificationPermissions(doc, actor).canVerify,
    canReturn: doc.status === STATUS.PENDING_VERIFICATION && verificationPermissions(doc, actor).canReturn,
  };
};

const updateDraft = async (advanceId, data, site, actor) => {
  const doc = await getById(advanceId, site);
  if (!sameId(doc.requester, actor) || ![STATUS.DRAFT, STATUS.RETURNED].includes(doc.status)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Hanya pengaju yang dapat mengubah Cash Advance draf atau yang dikembalikan');
  }
  const beneficiary = await Contact.findOne({ _id: data.beneficiary, site, deleted: false }).setOptions({
    autopopulate: false,
  });
  if (!beneficiary) throw new ApiError(httpStatus.BAD_REQUEST, 'Penerima kasbon tidak ditemukan');
  if (new Date(data.dueDate) < new Date(data.transactionDate)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal jatuh tempo tidak boleh sebelum tanggal pengajuan');
  }
  Object.assign(doc, {
    transactionDate: data.transactionDate,
    dueDate: data.dueDate,
    beneficiary: beneficiary._id,
    purpose: data.purpose,
    requestedAmount: data.requestedAmount,
    attachments: data.attachments || doc.attachments,
  });
  if (doc.status === STATUS.RETURNED) doc.status = STATUS.DRAFT;
  addEvent(doc, 'UPDATED', actor);
  await doc.save();
  return withBalance(doc);
};

const submit = async (advanceId, site, actor) => {
  const doc = await getById(advanceId, site);
  if (!sameId(doc.requester, actor) || ![STATUS.DRAFT, STATUS.RETURNED].includes(doc.status)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cash Advance ini tidak dapat diajukan');
  }
  doc.status = STATUS.PENDING_VERIFICATION;
  addEvent(doc, 'SUBMITTED', actor);
  await doc.save();
  return withBalance(doc);
};

const verify = async (advanceId, data, site, actor) => {
  const doc = await getById(advanceId, site);
  if (!verificationPermissions(doc, actor).canVerify)
    throw new ApiError(httpStatus.FORBIDDEN, 'Anda tidak memiliki akses untuk memverifikasi Cash Advance ini');
  if (doc.status !== STATUS.PENDING_VERIFICATION)
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cash Advance tidak menunggu verifikasi');
  const approvedAmount = Number(data.approvedAmount ?? doc.requestedAmount);
  if (!(approvedAmount > 0) || approvedAmount > doc.requestedAmount) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Nilai disetujui harus lebih dari 0 dan tidak melebihi nilai pengajuan');
  }
  doc.status = STATUS.APPROVED;
  doc.approvedAmount = approvedAmount;
  doc.verifiedAt = new Date();
  doc.verifiedBy = idOf(actor);
  addEvent(doc, 'VERIFIED', actor, data.note || '', approvedAmount);
  await doc.save();
  return withBalance(doc);
};

const returnForCorrection = async (advanceId, reason, site, actor) => {
  const doc = await getById(advanceId, site);
  if (doc.status !== STATUS.PENDING_VERIFICATION)
    throw new ApiError(httpStatus.BAD_REQUEST, 'Cash Advance tidak menunggu verifikasi');
  if (sameId(doc.requester, actor))
    throw new ApiError(httpStatus.FORBIDDEN, 'Pengaju tidak dapat mengembalikan Cash Advance sendiri');
  doc.status = STATUS.RETURNED;
  addEvent(doc, 'RETURNED', actor, reason);
  await doc.save();
  return withBalance(doc);
};

const cancel = async (advanceId, reason, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getById(advanceId, site, session);
    if (
      !sameId(doc.requester, actor) ||
      ![STATUS.DRAFT, STATUS.RETURNED, STATUS.PENDING_VERIFICATION, STATUS.APPROVED].includes(doc.status)
    ) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Cash Advance ini tidak dapat dibatalkan');
    }
    if (doc.disbursedAmount > 0)
      throw new ApiError(httpStatus.BAD_REQUEST, 'Kasbon yang sudah dicairkan harus diselesaikan dengan pengembalian dana');
    const activePayout = await PurchasePaymentRequest.findOne({
      site,
      cashAdvance: doc._id,
      kind: PAYMENT_REQUEST_KIND.CASH_ADVANCE,
      status: { $in: OPEN_PR_STATUSES },
    })
      .setOptions({ autopopulate: false })
      .session(session);
    if (activePayout)
      throw new ApiError(httpStatus.BAD_REQUEST, `Batalkan PR pencairan ${activePayout.transactionNumber} terlebih dahulu`);
    doc.status = STATUS.CANCELLED;
    doc.cancelledAt = new Date();
    addEvent(doc, 'CANCELLED', actor, reason);
    await doc.save({ session });
    await session.commitTransaction();
    return withBalance(doc);
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const createPaymentRequest = async (advanceId, data, site, actor, kind = PAYMENT_REQUEST_KIND.CASH_ADVANCE) => {
  if (!canSeeAll(actor))
    throw new ApiError(httpStatus.FORBIDDEN, 'Hanya Finance atau Accounting yang dapat membuat PR Cash Advance');
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getById(advanceId, site, session);
    const isPayout = kind === PAYMENT_REQUEST_KIND.CASH_ADVANCE;
    if (isPayout && doc.status !== STATUS.APPROVED) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Pencairan PR hanya dapat dibuat satu kali setelah Cash Advance disetujui');
    }
    const { reimbursementOutstanding } = calc.balancesOf(doc);
    if (!isPayout && (doc.status === STATUS.CANCELLED || doc.status === STATUS.CLOSED || reimbursementOutstanding <= 0)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ada penggantian karyawan yang siap diajukan');
    }
    const directAccount = await common.getMappedAccount(site, isPayout ? 'operational_advance' : 'employee_payable');
    await common.assertAccountInSite(directAccount, site);
    await assertPostableAccounts([directAccount]);
    const existing = await PurchasePaymentRequest.findOne({
      site,
      cashAdvance: doc._id,
      kind,
      status: { $in: OPEN_PR_STATUSES },
    }).session(session);
    if (existing) throw new ApiError(httpStatus.CONFLICT, `Masih ada PR ${existing.transactionNumber} yang belum dibayar`);
    if (!data.paymentSchedule || !data.depositAccount)
      throw new ApiError(httpStatus.BAD_REQUEST, 'Jadwal pembayaran dan rekening sumber wajib diisi');
    await funding.getFundingAccount(data.depositAccount, site, session);
    const amount = isPayout ? doc.approvedAmount : reimbursementOutstanding;
    if (isPayout) doc.advanceAccount = directAccount;
    else doc.employeePayableAccount = directAccount;
    const transactionNumber = await generatePurchaseNumber(site, 'paymentRequest', { session });
    const [request] = await PurchasePaymentRequest.create(
      [
        {
          site,
          transactionNumber,
          transactionDate: data.transactionDate || new Date(),
          dueDate: data.paymentSchedule,
          paymentSchedule: data.paymentSchedule,
          depositAccount: data.depositAccount,
          kind,
          cashAdvance: doc._id,
          vendor: doc.beneficiary,
          vendors: [doc.beneficiary],
          purchaseOrder: null,
          items: [],
          amount,
          advanceAccount: directAccount,
          memo: data.memo || `${isPayout ? 'Pencairan' : 'Penggantian'} ${doc.transactionNumber}`,
          status: PAYMENT_REQUEST_STATUS.DRAFT,
          createdBy: idOf(actor),
          updatedBy: idOf(actor),
        },
      ],
      { session }
    );
    if (isPayout) doc.payoutRequests.push(request._id);
    else doc.reimbursementRequests.push(request._id);
    addEvent(
      doc,
      isPayout ? 'PAYOUT_PR_CREATED' : 'REIMBURSEMENT_PR_CREATED',
      actor,
      request.transactionNumber,
      amount,
      request._id
    );
    await doc.save({ session });
    await session.commitTransaction();
    return request;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const recordPayoutPaid = async ({ advanceId, amount, requestId, actor, session, site }) => {
  const doc = await getById(advanceId, site, session);
  if (round2(amount) !== round2(doc.approvedAmount) || doc.disbursedAmount > 0) {
    throw new ApiError(httpStatus.CONFLICT, 'Nilai pencairan Cash Advance berubah atau sudah pernah dibayar');
  }
  doc.disbursedAmount = round2(doc.disbursedAmount + amount);
  doc.status = STATUS.DISBURSED;
  addEvent(doc, 'DISBURSED', actor, '', amount, requestId);
  await doc.save({ session });
};

const recordReimbursementPaid = async ({ advanceId, amount, requestId, actor, session, site }) => {
  const doc = await getById(advanceId, site, session);
  const { reimbursementOutstanding } = calc.balancesOf(doc);
  if (round2(amount) > reimbursementOutstanding)
    throw new ApiError(httpStatus.CONFLICT, 'Nilai penggantian melebihi hutang karyawan yang masih terbuka');
  doc.reimbursedAmount = round2(doc.reimbursedAmount + amount);
  doc.status = STATUS.SETTLING;
  addEvent(doc, 'REIMBURSED', actor, '', amount, requestId);
  await doc.save({ session });
};

const recordVoucherVoided = async ({ advanceId, amount, requestId, actor, session, site, kind }) => {
  const doc = await getById(advanceId, site, session);
  if (kind === PAYMENT_REQUEST_KIND.CASH_ADVANCE) {
    if (doc.usedAmount || doc.refundedAmount)
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Pencairan tidak dapat dibatalkan setelah ada settlement atau pengembalian dana'
      );
    doc.disbursedAmount = Math.max(0, round2(doc.disbursedAmount - amount));
    doc.status = STATUS.APPROVED;
  } else {
    doc.reimbursedAmount = Math.max(0, round2(doc.reimbursedAmount - amount));
    doc.status = STATUS.SETTLING;
  }
  addEvent(doc, 'PAYMENT_VOIDED', actor, '', amount, requestId);
  await doc.save({ session });
};

const settleExpenseInSession = async ({ advanceId, expenseId, amount, site, actor, session }) => {
  const doc = await getById(advanceId, site, session);
  if (![STATUS.DISBURSED, STATUS.SETTLING].includes(doc.status)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Biaya hanya dapat diselesaikan dari Cash Advance yang sudah dicairkan');
  }
  if (doc.expenses.some((id) => sameId(id, expenseId)))
    throw new ApiError(httpStatus.CONFLICT, 'Biaya ini sudah ditautkan ke Cash Advance');
  const { cashOutstanding } = calc.balancesOf(doc);
  const split = calc.settlementSplit(amount, cashOutstanding);
  const amountUsed = split.usedAmount;
  const reimbursement = split.reimbursementAmount;
  doc.usedAmount = round2(doc.usedAmount + amountUsed);
  doc.reimbursementDueAmount = round2(doc.reimbursementDueAmount + reimbursement);
  doc.expenses.push(expenseId);
  doc.status = STATUS.SETTLING;
  addEvent(doc, 'EXPENSE_SETTLED', actor, '', amount, expenseId);
  await doc.save({ session });
  const operationalAdvance = doc.advanceAccount || (await common.getMappedAccount(site, 'operational_advance'));
  const employeePayable =
    reimbursement > 0 ? doc.employeePayableAccount || (await common.getMappedAccount(site, 'employee_payable')) : null;
  if (reimbursement > 0 && !doc.employeePayableAccount) doc.employeePayableAccount = employeePayable;
  await common.assertAccountInSite(operationalAdvance, site);
  if (employeePayable) await common.assertAccountInSite(employeePayable, site);
  await assertPostableAccounts([operationalAdvance, employeePayable].filter(Boolean));
  return { amountUsed, reimbursement, operationalAdvance, employeePayable };
};

const reverseExpenseInSession = async ({ advanceId, expense, site, actor, session }) => {
  const doc = await getById(advanceId, site, session);
  if ([STATUS.CLOSED, STATUS.CANCELLED].includes(doc.status)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Settlement biaya dari Cash Advance yang ditutup tidak dapat dibatalkan');
  }
  if (doc.reimbursedAmount > 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Settlement tidak dapat dibatalkan setelah ada penggantian yang dibayar');
  }
  const reimbursementRequest = await PurchasePaymentRequest.findOne({
    site,
    cashAdvance: doc._id,
    kind: PAYMENT_REQUEST_KIND.REIMBURSEMENT,
    status: { $in: PAYMENT_REQUEST_AMOUNT_HOLD_STATUSES },
  })
    .setOptions({ autopopulate: false })
    .session(session);
  if (reimbursementRequest) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Batalkan PR penggantian ${reimbursementRequest.transactionNumber} terlebih dahulu`
    );
  }
  if (!doc.expenses.some((id) => sameId(id, expense._id))) return;
  doc.usedAmount = Math.max(0, round2(doc.usedAmount - Number(expense.cashAdvanceUsedAmount || 0)));
  doc.reimbursementDueAmount = Math.max(0, round2(doc.reimbursementDueAmount - Number(expense.employeePayableAmount || 0)));
  doc.expenses = doc.expenses.filter((id) => !sameId(id, expense._id));
  doc.status = doc.disbursedAmount > 0 ? STATUS.SETTLING : STATUS.APPROVED;
  addEvent(doc, 'EXPENSE_SETTLEMENT_REVERSED', actor, expense.transactionNumber, expense.finalAmount, expense._id);
  await doc.save({ session });
};

const recordRefund = async (advanceId, data, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getById(advanceId, site, session);
    const amount = round2(data.amount);
    const { cashOutstanding } = calc.balancesOf(doc);
    if (!(amount > 0) || amount > cashOutstanding)
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Nilai pengembalian harus positif dan tidak melebihi sisa kasbon (${cashOutstanding})`
      );
    if (![STATUS.DISBURSED, STATUS.SETTLING].includes(doc.status))
      throw new ApiError(httpStatus.BAD_REQUEST, 'Cash Advance belum dicairkan atau sudah ditutup');
    const date = new Date(data.transactionDate);
    await common.assertPeriodOpen(date, site);
    const sourceAccount = await funding.getFundingAccount(data.account, site, session);
    const operationalAdvance = doc.advanceAccount || (await common.getMappedAccount(site, 'operational_advance'));
    await common.assertAccountInSite(operationalAdvance, site);
    await assertPostableAccounts([operationalAdvance]);
    const description = `Pengembalian Cash Advance ${doc.transactionNumber}`;
    const journal = await journalService.createJournalTransaction(
      {
        site,
        transactionDate: date,
        notes: data.memo || description,
        sourceType: JOURNAL_SOURCE.CASH_ADVANCE,
        sourceId: doc._id,
        transactionDetail: [
          { account: sourceAccount._id, description, debit: amount, credit: 0 },
          { account: operationalAdvance, description, debit: 0, credit: amount },
        ],
      },
      session,
      idOf(actor)
    );
    doc.refundedAmount = round2(doc.refundedAmount + amount);
    doc.refundJournals.push(journal._id);
    const fullRefund = doc.expenses.length === 0 && round2(doc.refundedAmount) === round2(doc.disbursedAmount);
    if (fullRefund) {
      doc.status = STATUS.CANCELLED;
      doc.cancelledAt = new Date();
    } else {
      doc.status = STATUS.SETTLING;
    }
    addEvent(doc, 'REFUNDED', actor, data.memo || '', amount, journal._id);
    await doc.save({ session });
    await session.commitTransaction();
    return withBalance(doc);
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const close = async (advanceId, data, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getById(advanceId, site, session);
    if (![STATUS.DISBURSED, STATUS.SETTLING].includes(doc.status)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Cash Advance hanya dapat ditutup setelah dicairkan dan diselesaikan');
    }
    const pendingExpenses = await PurchaseBill.exists({
      _id: { $in: doc.expenses },
      site,
      expenseStage: { $in: ['DRAFT', 'PENDING_VERIFICATION', 'RETURNED', 'PENDING_APPROVAL'] },
    }).session(session);
    const closeable = calc.assertCloseable({ advance: doc, hasOpenExpenses: Boolean(pendingExpenses) });
    if (!closeable.ok) throw new ApiError(httpStatus.BAD_REQUEST, closeable.reason);
    doc.status = STATUS.CLOSED;
    doc.closedAt = new Date();
    addEvent(doc, 'CLOSED', actor, data.note || 'Saldo dan kewajiban telah selesai');
    await doc.save({ session });
    await session.commitTransaction();
    return withBalance(doc);
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const eligibleForExpense = async (site, requester) => {
  const docs = await CashAdvance.find({
    site,
    requester: idOf(requester),
    status: { $in: [STATUS.DISBURSED, STATUS.SETTLING] },
  })
    .setOptions({ autopopulate: false })
    .sort({ transactionDate: -1 });
  return docs.filter((doc) => calc.balancesOf(doc).cashOutstanding > 0).map(withBalance);
};

module.exports = {
  createDraft,
  getList,
  getDetail,
  updateDraft,
  submit,
  verify,
  returnForCorrection,
  cancel,
  createPaymentRequest,
  recordPayoutPaid,
  recordReimbursementPaid,
  recordVoucherVoided,
  settleExpenseInSession,
  reverseExpenseInSession,
  recordRefund,
  close,
  eligibleForExpense,
};
