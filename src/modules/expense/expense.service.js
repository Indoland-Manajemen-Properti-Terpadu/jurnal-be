const httpStatus = require('http-status');
const mongoose = require('mongoose');
const moment = require('moment-timezone');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { roundMoney } = require('../../utils/money');
const { Expense } = require('./expense.model');
const { ExpensePayment } = require('./expensePayment.model');
const {
  EXPENSE_STATUS,
  EXPENSE_STATUS_LABEL,
  EXPENSE_PAYABLE_STATUSES,
  EXPENSE_PAYMENT_STATUS,
  EXPENSE_JOURNAL_SOURCE,
  EXPENSE_CATEGORY_IDS,
  EXPENSE_POSTED_STATUSES,
  EXPENSE_APPROVAL_STEP,
} = require('./expense.constant');
const {
  calculateExpense,
  buildExpenseJournalLines,
  buildExpensePaymentJournalLines,
  expenseRemaining,
  expenseStatusAfterPayment,
  isOverdue,
} = require('./expense.calc');
const { buildExpenseReport, listPeriods, periodSql, GROUP_BY } = require('./expense.report');
const { Account } = require('../account/account.model');
const { User } = require('../../models/user.model');
const { Contact } = require('../contact/contact.model');
const { Tax } = require('../tax/tax.model');
const { PaymentMethod } = require('../paymentMethod/paymentMethod.model');
const { assertPostableAccounts, isHeadAccount } = require('../account/account.hierarchy');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const settingService = require('../setting/setting.service');
const journalService = require('../journal/journal.service');
const common = require('../purchase/purchase.common');
const engine = require('../approval/approval.engine');
const approvalService = require('../approval/approval.service');

const APP_TIMEZONE = 'Asia/Jakarta';

const SORTABLE = ['transactionDate', 'createdAt', 'transactionNumber', 'totalAmount', 'dueDate'];

const idOf = (value) => (value && value._id ? value._id : value) || null;
const uniq = (ids) => [...new Set(ids.filter(Boolean).map(String))];

const withSession = (query, session) => (session ? query.session(session) : query);

/** The account must belong to the site and be postable (not a head account). */
const assertAccounts = async (ids, site, message) => {
  const unique = uniq(ids);
  if (unique.length === 0) return;
  const count = await Account.countDocuments({ _id: { $in: unique }, site });
  if (count !== unique.length) throw new ApiError(httpStatus.BAD_REQUEST, message);
  await assertPostableAccounts(unique);
};

/** Expense lines must use postable accounts of an expense category. */
const assertExpenseAccounts = async (ids, site) => {
  const unique = uniq(ids);
  const accounts = await Account.find({ _id: { $in: unique }, site, deleted: false })
    .setOptions({ autopopulate: false })
    .populate({ path: 'category', select: 'categoryID', options: { autopopulate: false } });
  const byId = new Map(accounts.map((a) => [String(a._id), a]));
  const invalid = unique.some((id) => {
    const account = byId.get(id);
    return (
      !account ||
      account.isArchived ||
      isHeadAccount(account) ||
      !EXPENSE_CATEGORY_IDS.includes(account.category?.categoryID)
    );
  });
  if (invalid) throw new ApiError(httpStatus.BAD_REQUEST, 'Akun biaya tidak ditemukan, tidak aktif, atau bukan akun biaya');
};

const getExpenseById = async (expenseId, site, { session } = {}) => {
  const doc = await withSession(Expense.findOne({ _id: expenseId, site }), session);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Biaya tidak ditemukan');
  return doc;
};

const getPaymentById = async (paymentId, site, { session } = {}) => {
  const doc = await withSession(ExpensePayment.findOne({ _id: paymentId, site }), session);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Pembayaran biaya tidak ditemukan');
  return doc;
};

const baseView = (doc) => ({
  ...doc.toJSON(),
  statusLabel: EXPENSE_STATUS_LABEL[doc.status],
  isOverdue: isOverdue(doc),
});

/** The expense with the payments recorded for it and, for the screen of an actor, the state of its approval. */
const toView = async (doc, site, actor = null) => {
  const payments = await ExpensePayment.find({ site, expense: doc._id }).sort({ transactionDate: 1, createdAt: 1 });
  const userIds = [
    ...new Set([doc.createdBy, doc.rejectedBy, ...(doc.approvals || []).map((a) => a.by)].filter(Boolean).map(String)),
  ];
  const users =
    userIds.length > 0
      ? await User.find({ _id: { $in: userIds } })
          .setOptions({ autopopulate: false })
          .select('name email')
          .lean()
      : [];
  const userOf = (id) => {
    const user = id ? users.find((u) => String(u._id) === String(id)) : null;
    return user ? { id: String(user._id), name: user.name || user.email } : null;
  };
  return {
    ...baseView(doc),
    ...(actor && engine.approvalView(doc, actor, { segregation: await common.getSegregationOfDuties(site) })),
    createdByUser: userOf(doc.createdBy),
    rejectedByUser: userOf(doc.rejectedBy),
    approvalHistory: (doc.approvals || []).map((a) => ({ level: a.level, by: userOf(a.by), at: a.at, note: a.note })),
    payments: payments.map((p) => p.toJSON()),
    // decimal places of the site, so the screen shows the amounts the same way
    precision: await settingService.getDecimalPrecision(site),
  };
};

/** Cash/bank account to pay from: the typed one, else the payment method's, else the default deposit account. */
const resolveDepositAccount = async (depositAccount, paymentMethodId, site) => {
  if (depositAccount) return depositAccount;
  const method = paymentMethodId ? await PaymentMethod.findOne({ _id: paymentMethodId, site }) : null;
  return idOf(method && method.defaultAccount) || common.getMappedAccount(site, 'default_deposit_account');
};

const assertPaymentMethod = async (paymentMethod, site) => {
  if (paymentMethod && !(await PaymentMethod.exists({ _id: paymentMethod, site }))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Metode pembayaran tidak ditemukan');
  }
};

/**
 * Book an approved expense: make its journal and set what is owed. Paid at once: Dr expense, Cr cash/bank. Pay later:
 * Dr expense, Cr accounts payable (paid with `payExpense`). Accounts are checked again, they may have changed since the
 * request was made. Runs in the transaction of the approval.
 */
const postExpense = async (doc, site, userId, session) => {
  const contact = await withSession(Contact.findOne({ _id: idOf(doc.contact), site }), session);
  const taxIds = uniq(doc.lines.map((l) => idOf(l.tax)));
  const taxes =
    taxIds.length > 0
      ? await withSession(Tax.find({ _id: { $in: taxIds }, site }).setOptions({ autopopulate: false }), session)
      : [];
  const taxAccountOf = new Map(taxes.map((t) => [String(t._id), idOf(t.purchaseAccount)]));
  if (taxIds.some((id) => !taxAccountOf.get(id))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pajak tidak ditemukan atau belum punya akun pajak pembelian');
  }
  const creditAccount = idOf(doc.depositAccount) || idOf(doc.payableAccount);
  const deductions = doc.deductions.map((d) => ({ account: idOf(d.account), amount: d.amount }));
  await assertExpenseAccounts(
    doc.lines.map((l) => idOf(l.expenseAccount)),
    site
  );
  await assertAccounts(
    [creditAccount, ...deductions.map((d) => d.account), ...taxAccountOf.values()],
    site,
    'Akun kas/bank, hutang, potongan, atau pajak tidak ditemukan'
  );
  await common.assertPeriodOpen(doc.transactionDate, site);

  const description = `Biaya ${doc.transactionNumber}${
    contact ? ` - ${contact.companyName || contact.displayName || ''}` : ''
  }`.trim();
  let transactionDetail;
  try {
    transactionDetail = buildExpenseJournalLines({
      lines: doc.lines.map((l) => ({
        expenseAccount: idOf(l.expenseAccount),
        taxAccount: l.tax ? taxAccountOf.get(String(idOf(l.tax))) : null,
        amount: l.amount,
        taxAmount: l.taxAmount,
      })),
      deductions,
      creditAccount,
      netAmount: doc.netAmount,
      description,
    });
  } catch (error) {
    throw new ApiError(httpStatus.BAD_REQUEST, error.message);
  }
  const journal = await journalService.createJournalTransaction(
    {
      site,
      transactionDate: doc.transactionDate,
      notes: doc.referenceNumber ? `${description} (${doc.referenceNumber})` : description,
      transactionDetail,
      sourceType: EXPENSE_JOURNAL_SOURCE.EXPENSE,
      sourceId: doc._id,
      tags: doc.tags,
    },
    session,
    userId
  );
  Object.assign(doc, {
    journalTransaction: journal._id,
    paidAmount: doc.payLater ? 0 : doc.netAmount,
    remainingAmount: doc.payLater ? doc.netAmount : 0,
    status: doc.payLater ? EXPENSE_STATUS.UNPAID : EXPENSE_STATUS.PAID,
    approvalStage: null,
    updatedBy: userId,
  });
};

/**
 * Request an expense. It waits for approval (Settings > Alur Persetujuan) and has no journal before that: nothing is
 * booked, no money moves. The accounts to credit are fixed now; the journal is made by `approveExpense`.
 * @param {Object} data - `{ transactionDate, payLater, dueDate, contact, paymentMethod, depositAccount, referenceNumber,
 *   lines: [{ expenseAccount, description, amount, tax, tags }], deductions: [{ account, description, amount }], tags, memo }`
 */
const createExpense = async (data, site, userId) => {
  const precision = await settingService.getDecimalPrecision(site);
  await assertPaymentMethod(data.paymentMethod, site);
  const contact = await Contact.findOne({ _id: data.contact, site });
  if (!contact) throw new ApiError(httpStatus.BAD_REQUEST, 'Penerima tidak ditemukan');
  await assertExpenseAccounts(
    data.lines.map((l) => l.expenseAccount),
    site
  );
  await assertAccounts(
    data.deductions.map((d) => d.account),
    site,
    'Akun potongan tidak ditemukan'
  );
  if (data.payLater && data.dueDate && moment(data.dueDate).isBefore(data.transactionDate, 'day')) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Jatuh tempo tidak boleh sebelum tanggal transaksi');
  }

  const taxIds = uniq(data.lines.map((l) => l.tax));
  const taxes = taxIds.length > 0 ? await Tax.find({ _id: { $in: taxIds }, site }).setOptions({ autopopulate: false }) : [];
  const taxOf = new Map(taxes.map((t) => [String(t._id), t]));
  if (taxIds.some((id) => !taxOf.has(id) || !taxOf.get(id).purchaseAccount)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pajak tidak ditemukan atau belum punya akun pajak pembelian');
  }
  await assertPostableAccounts(taxes.map((t) => idOf(t.purchaseAccount)));

  let totals;
  try {
    totals = calculateExpense(
      {
        lines: data.lines.map((l) => ({ ...l, taxRate: l.tax ? taxOf.get(String(l.tax)).rate : 0 })),
        deductions: data.deductions,
      },
      precision
    );
  } catch (error) {
    throw new ApiError(httpStatus.BAD_REQUEST, error.message);
  }
  await common.assertPeriodOpen(data.transactionDate, site);
  const plan = await approvalService.getPlanFor(site, EXPENSE_APPROVAL_STEP, totals.totalAmount);

  let depositAccount = null;
  let payableAccount = null;
  if (data.payLater) {
    payableAccount =
      idOf(contact.mappingAccount && contact.mappingAccount.apAccount) ||
      (await common.getMappedAccount(site, 'accounts_payable'));
    await assertPostableAccounts([payableAccount]);
  } else {
    depositAccount = await resolveDepositAccount(data.depositAccount, data.paymentMethod, site);
    await assertAccounts([depositAccount], site, 'Akun kas/bank tidak ditemukan');
  }

  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const transactionNumber = await generatePurchaseNumber(site, 'expense', { session });
    const doc = new Expense({
      site,
      transactionNumber,
      transactionDate: data.transactionDate,
      payLater: !!data.payLater,
      dueDate: data.payLater ? data.dueDate || data.transactionDate : null,
      contact: contact._id,
      paymentMethod: data.paymentMethod || null,
      depositAccount,
      payableAccount,
      referenceNumber: data.referenceNumber,
      lines: totals.lines.map(({ taxRate, ...line }) => line),
      deductions: data.deductions,
      subtotal: totals.subtotal,
      taxAmount: totals.taxAmount,
      totalAmount: totals.totalAmount,
      deductionAmount: totals.deductionAmount,
      netAmount: totals.netAmount,
      status: EXPENSE_STATUS.PENDING_APPROVAL,
      tags: data.tags,
      memo: data.memo,
      createdBy: userId,
      updatedBy: userId,
    });
    engine.submitForApproval(doc, plan);
    await doc.save({ session });
    await session.commitTransaction();
    logger.info('Biaya diajukan', { id: doc.id, transactionNumber, totalAmount: doc.totalAmount });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Approve the waiting level. After the last level the expense is booked (journal) in the same transaction, so an
 * approved expense never lacks its journal. Refused when the period of the expense is closed.
 * @param {Object} actor - the user (with `accessRole`)
 */
const approveExpense = async (expenseId, note, site, actor) => {
  const segregation = await common.getSegregationOfDuties(site);
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getExpenseById(expenseId, site, { session });
    common.assertStatus(doc, [EXPENSE_STATUS.PENDING_APPROVAL], 'Biaya tidak sedang menunggu persetujuan');
    if (engine.recordApproval(doc, actor, note, { segregation })) {
      await postExpense(doc, site, actor.id, session);
    }
    await doc.save({ session });
    await session.commitTransaction();
    logger.info('Biaya disetujui', { id: doc.id, status: doc.status, by: actor.id });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** Reject a waiting expense with a reason. It never got a journal; a new request can be made. */
const rejectExpense = async (expenseId, reason, site, actor) => {
  const doc = await getExpenseById(expenseId, site);
  common.assertStatus(doc, [EXPENSE_STATUS.PENDING_APPROVAL], 'Biaya tidak sedang menunggu persetujuan');
  engine.recordRejection(doc, actor, reason, { segregation: await common.getSegregationOfDuties(site) });
  doc.status = EXPENSE_STATUS.REJECTED;
  doc.updatedBy = actor.id;
  await doc.save();
  logger.info('Biaya ditolak', { id: doc.id, by: actor.id });
  return doc;
};

const getExpenses = async (site, query = {}) => {
  const filter = { site };
  if (query.status) filter.status = { $in: [].concat(query.status) };
  if (query.contact) filter.contact = query.contact;
  if (query.payLater !== undefined) filter.payLater = query.payLater;
  if (query.overdue) {
    filter.status = { $in: EXPENSE_PAYABLE_STATUSES };
    filter.dueDate = { $lt: moment().startOf('day').toDate() };
  }
  if (query.search) Object.assign(filter, common.numberSearch(query.search));
  if (query.startDate || query.endDate) {
    filter.transactionDate = {};
    if (query.startDate) filter.transactionDate.$gte = new Date(query.startDate);
    if (query.endDate) filter.transactionDate.$lte = new Date(query.endDate);
  }
  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const result = await Expense.paginate(filter, {
    sortBy: `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`,
    page: query.page,
    limit: query.limit,
    autopopulate: true,
  });
  result.results = result.results.map(baseView);
  result.precision = await settingService.getDecimalPrecision(site);
  return result;
};

/**
 * Change what does not touch the journal: reference, memo and tags. Amounts and accounts cannot change once requested;
 * void the expense and record it again.
 */
const updateExpense = async (expenseId, data, site, userId) => {
  const doc = await getExpenseById(expenseId, site);
  common.assertStatus(
    doc,
    Object.values(EXPENSE_STATUS).filter((s) => ![EXPENSE_STATUS.VOID, EXPENSE_STATUS.REJECTED].includes(s)),
    'Biaya yang dibatalkan atau ditolak tidak bisa diubah'
  );
  Object.assign(doc, data);
  doc.updatedBy = userId;
  return doc.save();
};

/**
 * Pay an unpaid expense, all or part of it (journal: Dr accounts payable, Cr cash/bank).
 * @param {Object} data - `{ transactionDate, amount?, depositAccount?, paymentMethod?, referenceNumber?, memo? }`; amount
 *   defaults to what is left
 */
const payExpense = async (expenseId, data, site, userId) => {
  const precision = await settingService.getDecimalPrecision(site);
  await assertPaymentMethod(data.paymentMethod, site);
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const expense = await getExpenseById(expenseId, site, { session });
    common.assertStatus(expense, EXPENSE_PAYABLE_STATUSES, 'Biaya ini sudah lunas atau dibatalkan');
    const remaining = expenseRemaining(expense, precision);
    const amount = roundMoney(data.amount === undefined ? remaining : data.amount, precision);
    if (amount <= 0 || amount > remaining) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Jumlah bayar harus lebih dari 0 dan tidak lebih dari sisa tagihan (${remaining})`
      );
    }
    if (moment(data.transactionDate).isBefore(expense.transactionDate, 'day')) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal bayar tidak boleh sebelum tanggal biaya');
    }
    await common.assertPeriodOpen(data.transactionDate, site);
    const depositAccount = await resolveDepositAccount(data.depositAccount, data.paymentMethod, site);
    await assertAccounts([depositAccount], site, 'Akun kas/bank tidak ditemukan');

    const transactionNumber = await generatePurchaseNumber(site, 'expensePayment', { session });
    const description = `Pembayaran biaya ${expense.transactionNumber}`;
    const paymentObjectId = new mongoose.Types.ObjectId();
    const journal = await journalService.createJournalTransaction(
      {
        site,
        transactionDate: data.transactionDate,
        notes: data.referenceNumber ? `${description} (${data.referenceNumber})` : description,
        transactionDetail: buildExpensePaymentJournalLines({
          payableAccount: idOf(expense.payableAccount),
          depositAccount,
          amount,
          description,
        }),
        sourceType: EXPENSE_JOURNAL_SOURCE.PAYMENT,
        sourceId: paymentObjectId,
        tags: expense.tags,
      },
      session,
      userId
    );
    const [payment] = await ExpensePayment.create(
      [
        {
          _id: paymentObjectId,
          site,
          transactionNumber,
          transactionDate: data.transactionDate,
          expense: expense._id,
          amount,
          depositAccount,
          paymentMethod: data.paymentMethod || null,
          referenceNumber: data.referenceNumber,
          memo: data.memo,
          status: EXPENSE_PAYMENT_STATUS.PAID,
          journalTransaction: journal._id,
          createdBy: userId,
          updatedBy: userId,
        },
      ],
      { session }
    );

    expense.paidAmount = roundMoney(expense.paidAmount + amount, precision);
    expense.remainingAmount = expenseRemaining(expense, precision);
    expense.status = expenseStatusAfterPayment(expense, precision);
    expense.updatedBy = userId;
    await expense.save({ session });

    await session.commitTransaction();
    logger.info('Pembayaran biaya dicatat', { id: payment.id, expense: expense.id, amount });
    return expense;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Void an expense. One that still waits for approval is simply withdrawn (it has no journal). A booked one has its
 * journal reversed, and must have its payments voided first.
 */
const voidExpense = async (expenseId, reason, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getExpenseById(expenseId, site, { session });
    common.assertStatus(
      doc,
      Object.values(EXPENSE_STATUS).filter((s) => ![EXPENSE_STATUS.VOID, EXPENSE_STATUS.REJECTED].includes(s)),
      'Biaya sudah dibatalkan atau ditolak'
    );
    const withdrawn = doc.status === EXPENSE_STATUS.PENDING_APPROVAL;
    const payments = await ExpensePayment.countDocuments({
      site,
      expense: doc._id,
      status: EXPENSE_PAYMENT_STATUS.PAID,
    }).session(session);
    if (payments > 0) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Biaya ini sudah ada pembayarannya. Batalkan pembayarannya terlebih dahulu'
      );
    }
    if (!withdrawn) {
      await common.assertPeriodOpen(doc.transactionDate, site);
      await journalService.voidJournalTransaction(doc.journalTransaction, userId, { session, bypassSourceBlock: true });
    }

    doc.approvalStage = null;
    Object.assign(doc, {
      status: EXPENSE_STATUS.VOID,
      remainingAmount: 0,
      voidReason: reason,
      voidedAt: new Date(),
      voidedBy: userId,
      updatedBy: userId,
    });
    await doc.save({ session });
    await session.commitTransaction();
    logger.info('Biaya dibatalkan', { id: doc.id, by: userId });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const getExpensePayments = async (site, query = {}) => {
  const filter = { site };
  if (query.expense) filter.expense = query.expense;
  if (query.status) filter.status = query.status;
  if (query.search) Object.assign(filter, common.numberSearch(query.search));
  if (query.startDate || query.endDate) {
    filter.transactionDate = {};
    if (query.startDate) filter.transactionDate.$gte = new Date(query.startDate);
    if (query.endDate) filter.transactionDate.$lte = new Date(query.endDate);
  }
  return ExpensePayment.paginate(filter, {
    sortBy: `transactionDate:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`,
    page: query.page,
    limit: query.limit,
    autopopulate: true,
  });
};

/** Void a payment: its journal is reversed and the amount is owed again. */
const voidExpensePayment = async (paymentId, reason, site, userId) => {
  const precision = await settingService.getDecimalPrecision(site);
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const payment = await getPaymentById(paymentId, site, { session });
    common.assertStatus(payment, [EXPENSE_PAYMENT_STATUS.PAID], 'Pembayaran sudah dibatalkan');
    const expense = await getExpenseById(payment.expense, site, { session });
    await common.assertPeriodOpen(payment.transactionDate, site);
    await journalService.voidJournalTransaction(payment.journalTransaction, userId, { session, bypassSourceBlock: true });

    expense.paidAmount = Math.max(0, roundMoney(expense.paidAmount - payment.amount, precision));
    expense.remainingAmount = expenseRemaining(expense, precision);
    expense.status = expenseStatusAfterPayment(expense, precision);
    expense.updatedBy = userId;
    await expense.save({ session });

    Object.assign(payment, { status: EXPENSE_PAYMENT_STATUS.VOID, voidReason: reason, updatedBy: userId });
    await payment.save({ session });
    await session.commitTransaction();
    logger.info('Pembayaran biaya dibatalkan', { id: payment.id, by: userId });
    return payment;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** Add attachments (receipts, invoices) to an expense that is not void. */
const addExpenseAttachments = async (expenseId, files, site) => {
  const doc = await getExpenseById(expenseId, site);
  if (doc.status === EXPENSE_STATUS.VOID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Lampiran tidak bisa ditambahkan pada biaya yang dibatalkan');
  }
  return common.addAttachments(doc, files, site);
};

/**
 * Expense per category and period: the lines (before tax) of booked expenses by the date of the expense, grouped by the
 * category of their account and by month, quarter or year. Expenses that wait, are rejected or void are not counted.
 * @param {Object} [query] - `{ startDate, endDate, groupBy }`; this year to today, by month, when not given
 */
const getExpenseReport = async (site, query = {}) => {
  const groupBy = GROUP_BY.includes(query.groupBy) ? query.groupBy : 'month';
  const end = query.endDate ? moment.tz(query.endDate, APP_TIMEZONE).endOf('day') : moment.tz(APP_TIMEZONE).endOf('day');
  const start = query.startDate ? moment.tz(query.startDate, APP_TIMEZONE).startOf('day') : end.clone().startOf('year');
  const periods = listPeriods(start, end, groupBy);
  if (periods.length > 120)
    throw new ApiError(httpStatus.BAD_REQUEST, 'Rentang waktu terlalu panjang untuk pengelompokan ini');

  const period = periodSql(groupBy, '$transactionDate', APP_TIMEZONE);
  const [rows, precision] = await Promise.all([
    Expense.aggregate([
      {
        $match: {
          site: new mongoose.Types.ObjectId(String(site)),
          deleted: false,
          status: { $in: EXPENSE_POSTED_STATUSES },
          transactionDate: { $gte: start.toDate(), $lte: end.toDate() },
        },
      },
      { $unwind: '$lines' },
      { $group: { _id: { account: '$lines.expenseAccount', period }, amount: { $sum: '$lines.amount' } } },
      { $project: { _id: 0, account: '$_id.account', period: '$_id.period', amount: 1 } },
    ]),
    settingService.getDecimalPrecision(site),
  ]);

  const accountDocs = await Account.find({ _id: { $in: uniq(rows.map((r) => r.account)) }, site })
    .setOptions({ autopopulate: false })
    .populate({ path: 'category', select: 'categoryID name', options: { autopopulate: false } })
    .lean();
  const accounts = new Map(
    accountDocs
      .filter((a) => a.category)
      .map((a) => [
        String(a._id),
        {
          id: String(a._id),
          accountNumber: a.accountNumber,
          name: a.name,
          category: { id: String(a.category._id), categoryID: a.category.categoryID, name: a.category.name },
        },
      ])
  );
  return {
    startDate: start.format('YYYY-MM-DD'),
    endDate: end.format('YYYY-MM-DD'),
    groupBy,
    precision,
    ...buildExpenseReport({ rows, accounts, periods, precision }),
  };
};

module.exports = {
  toView,
  approveExpense,
  rejectExpense,
  getExpenseReport,
  getExpenseById,
  createExpense,
  getExpenses,
  updateExpense,
  payExpense,
  voidExpense,
  getExpensePayments,
  voidExpensePayment,
  addExpenseAttachments,
};
