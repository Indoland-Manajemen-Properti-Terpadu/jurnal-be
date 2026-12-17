const mongoose = require('mongoose');
const httpStatus = require('http-status');
const moment = require('moment-timezone');
const ApiError = require('../../utils/ApiError');
const { Account } = require('../account/account.model');
const { isHeadAccount, assertPostableAccounts } = require('../account/account.hierarchy');
const { isAdvanceAccount } = require('./pettyCashAdvance.accounting');
const { Tax } = require('../tax/tax.model');
const { AccountMapping } = require('../setting/setting.model');
const { User } = require('../../models/user.model');
const accountingPeriodService = require('../accountingPeriod/accountingPeriod.service');
const engine = require('../approval/approval.engine');
const approvalPolicy = require('./pettyCash.approvalPolicy');
const approvalService = require('../approval/approval.service');
const { PettyCashFund } = require('./pettyCashFund.model');
const { PettyCashCashBook } = require('./pettyCashCashBook.model');
const { PettyCashVoucher } = require('./pettyCashVoucher.model');
const { PettyCashAdvance } = require('./pettyCashAdvance.model');
const { PettyCashSequence, PettyCashAuditLog, PettyCashUserRestriction } = require('./pettyCashSupport.model');
const calc = require('./pettyCash.calc');
const {
  APP_TIMEZONE,
  CASH_BOOK_TYPE,
  CASH_POCKET,
  POCKET_TYPE,
  DIRECTION,
  ERROR_CODE,
  EXPENSE_CATEGORY_IDS,
  FUND_STATUS,
  VOUCHER_STATUS,
  ADVANCE_STATUS,
  ADVANCE_RESERVED_STATUSES,
  ADVANCE_OUTSTANDING_STATUSES,
} = require('./pettyCash.constant');

const { ObjectId } = mongoose.Types;

/**
 * ApiError carrying a machine readable `errorCode` (in `data`).
 * @param {number} status
 * @param {string} errorCode - one of `ERROR_CODE`
 * @param {string} message
 * @param {*} [details]
 */
const fail = (status, errorCode, message, details) =>
  new ApiError(status, message, { errorCode, ...(details !== undefined && { details }) });

const toId = (value) => (value && value._id ? value._id : value);
const sameId = (a, b) => !!a && !!b && String(toId(a)) === String(toId(b));
const oid = (value) => new ObjectId(String(toId(value)));

/**
 * Run `fn(session)` in a MongoDB transaction; retried as a whole on transient write conflicts,
 * which is how concurrent writes on the same fund are serialised (see `lockFund`).
 * @template T
 * @param {(session: import('mongoose').ClientSession) => Promise<T>} fn
 * @returns {Promise<T>}
 */
const runInTransaction = async (fn) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};

/**
 * Lock a fund for the rest of the transaction: the write makes any other transaction that also locks
 * this fund conflict and retry, so balance checks and cash book sequences cannot interleave.
 * @returns {Promise<PettyCashFund>}
 */
const lockFund = async (fundId, site, session) => {
  if (!mongoose.Types.ObjectId.isValid(String(fundId))) {
    throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Kas kecil tidak ditemukan');
  }
  const fund = await PettyCashFund.findOneAndUpdate(
    { _id: fundId, site, deleted: false },
    { $inc: { lockVersion: 1 } },
    { new: true, session }
  );
  if (!fund) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Kas kecil tidak ditemukan');
  return fund;
};

/** Fund for reads that need no lock (previews, responses). */
const readFund = async (fundId, site) => {
  const fund = mongoose.Types.ObjectId.isValid(String(fundId)) ? await PettyCashFund.findOne({ _id: fundId, site }) : null;
  if (!fund) throw fail(httpStatus.NOT_FOUND, ERROR_CODE.NOT_FOUND, 'Kas kecil tidak ditemukan');
  return fund;
};

const assertFundActive = (fund) => {
  if (fund.status !== FUND_STATUS.ACTIVE) {
    throw fail(httpStatus.BAD_REQUEST, ERROR_CODE.FUND_NOT_ACTIVE, `Kas kecil ${fund.code} tidak aktif`);
  }
};

/**
 * Pockets of a fund as plain objects. Funds created before pockets existed only have the cash pocket,
 * holding the whole cash book balance.
 * @param {PettyCashFund} fund
 * @returns {Array<Object>}
 */
const pocketsOf = (fund) => {
  if (fund.pockets && fund.pockets.length > 0) {
    return fund.pockets.map((p) => (typeof p.toObject === 'function' ? p.toObject() : { ...p }));
  }
  return [
    { code: CASH_POCKET, name: 'Tunai', type: POCKET_TYPE.CASH, isActive: true, balance: calc.round2(fund.cashBalance) },
  ];
};

/**
 * A pocket of the fund; by default it must be active (new money may only move through active pockets).
 * @param {PettyCashFund} fund
 * @param {string} [code=CASH_POCKET]
 * @param {Object} [options] - { requireActive: true }
 */
const findPocket = (fund, code = CASH_POCKET, { requireActive = true } = {}) => {
  const pocket = pocketsOf(fund).find((p) => p.code === String(code || CASH_POCKET).toUpperCase());
  if (!pocket) {
    throw fail(httpStatus.BAD_REQUEST, ERROR_CODE.POCKET_NOT_FOUND, `Kantong ${code} tidak ada di kas kecil ${fund.code}`);
  }
  if (requireActive && !pocket.isActive) {
    throw fail(httpStatus.BAD_REQUEST, ERROR_CODE.POCKET_INACTIVE, `Kantong ${pocket.name} tidak aktif`);
  }
  return pocket;
};

/** Cash book filter for one pocket (entries written before pockets existed belong to the cash pocket). */
const pocketFilter = (code) => (code === CASH_POCKET ? { pocket: { $in: [CASH_POCKET, null] } } : { pocket: code });

/**
 * Append entries to the cash book of a locked fund and update its cached balances (fund and pocket).
 * Neither a pocket nor the fund may go below zero.
 * @param {PettyCashFund} fund - returned by `lockFund` in the same session
 * @param {Array<Object>} entries - { type, direction, amount, txnDate, pocket, refType, refId, journal, memo }
 *   `pocket` defaults to the cash pocket
 * @param {Object} ctx - { session, actor }
 * @returns {Promise<Array<PettyCashCashBook>>}
 */
const appendCashBook = async (fund, entries, { session, actor }) => {
  const pockets = pocketsOf(fund);
  const pocketByCode = new Map(pockets.map((p) => [p.code, p]));
  let balance = calc.round2(fund.cashBalance);
  let seq = fund.lastSeq;
  const docs = entries
    .filter((e) => calc.round2(e.amount) > 0)
    .map((e) => {
      const amount = calc.round2(e.amount);
      const pocket = pocketByCode.get(String(e.pocket || CASH_POCKET).toUpperCase());
      if (!pocket) {
        throw fail(
          httpStatus.BAD_REQUEST,
          ERROR_CODE.POCKET_NOT_FOUND,
          `Kantong ${e.pocket} tidak ada di kas kecil ${fund.code}`
        );
      }
      const sign = e.direction === DIRECTION.IN ? 1 : -1;
      pocket.balance = calc.round2(pocket.balance + sign * amount);
      balance = calc.round2(balance + sign * amount);
      if (pocket.balance < 0 || balance < 0) {
        throw fail(
          httpStatus.BAD_REQUEST,
          ERROR_CODE.INSUFFICIENT_BALANCE,
          `Saldo kantong ${pocket.name} di ${fund.code} tidak cukup untuk transaksi ini`,
          { pocket: pocket.code }
        );
      }
      seq += 1;
      return {
        site: fund.site,
        fund: fund._id,
        seq,
        txnDate: e.txnDate,
        type: e.type,
        direction: e.direction,
        amount,
        runningBalance: balance,
        pocket: pocket.code,
        pocketBalance: pocket.balance,
        refType: e.refType || null,
        refId: e.refId || null,
        journal: e.journal || null,
        externalReference: e.externalReference || null,
        memo: e.memo || null,
        createdBy: actor ? actor.id : null,
      };
    });
  if (docs.length === 0) return [];
  const created = await PettyCashCashBook.insertMany(docs, { session });
  await PettyCashFund.updateOne({ _id: fund._id }, { $set: { cashBalance: balance, lastSeq: seq, pockets } }, { session });
  // eslint-disable-next-line no-param-reassign
  fund.cashBalance = balance;
  // eslint-disable-next-line no-param-reassign
  fund.lastSeq = seq;
  // eslint-disable-next-line no-param-reassign
  fund.pockets = pockets;
  return created;
};

/**
 * Variance already put in the cash book by approved counts and not yet settled by a reimbursement,
 * per pocket (signed: short is negative).
 * @returns {Promise<Map<string, number>>}
 */
const unsettledVarianceByPocket = async (fundId, session) => {
  const rows = await PettyCashCashBook.aggregate([
    { $match: { fund: oid(fundId), type: CASH_BOOK_TYPE.VARIANCE_ADJUSTMENT, settledByReimbursement: null } },
    {
      $group: {
        _id: { $ifNull: ['$pocket', CASH_POCKET] },
        total: { $sum: { $cond: [{ $eq: ['$direction', DIRECTION.IN] }, '$amount', { $multiply: ['$amount', -1] }] } },
      },
    },
  ]).session(session || null);
  return new Map(rows.map((r) => [r._id, calc.round2(r.total)]));
};

/** Today (YYYY-MM-DD) in the application timezone. */
const today = () => moment().tz(APP_TIMEZONE).format('YYYY-MM-DD');

/** Accounting date (YYYY-MM-DD) stored as UTC midnight, like journal dates. */
const toDate = (value) => new Date(`${moment.utc(value).format('YYYY-MM-DD')}T00:00:00.000Z`);
const dateStr = (value) => moment.utc(value).format('YYYY-MM-DD');

/**
 * Gapless document number, e.g. `PCV/202610/0001`. Must run in the transaction that uses it, so an
 * aborted transaction does not burn a number.
 */
const nextNumber = async (site, docType, date, session) => {
  const period = moment.utc(date).format('YYYYMM');
  const sequence = await PettyCashSequence.findOneAndUpdate(
    { site, docType, period },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, session }
  );
  return `${docType}/${period}/${String(sequence.seq).padStart(4, '0')}`;
};

/**
 * Write an audit log entry (in the same transaction as the change).
 * @param {Object} entry - { site, entityType, entityId, action, before, after, reason }
 * @param {Object} ctx - { session, actor, ip }
 */
const audit = async (entry, { session, actor, ip }) => {
  await PettyCashAuditLog.create(
    [{ ...entry, performedBy: actor ? actor.id : null, ip: ip || null }],
    session ? { session } : {}
  );
};

/**
 * Accounting date must not be in a locked/closed period, and (unless allowed) not in the future.
 */
const assertDateAllowed = async (date, site, { allowFuture = false } = {}) => {
  const value = dateStr(date);
  if (!allowFuture && value > today()) {
    throw fail(httpStatus.BAD_REQUEST, ERROR_CODE.FUTURE_DATE_NOT_ALLOWED, 'Tanggal tidak boleh di masa depan');
  }
  const period = await accountingPeriodService.findActivePeriodForDate(toDate(value), site);
  if (period) {
    throw fail(
      httpStatus.BAD_REQUEST,
      ERROR_CODE.PERIOD_LOCKED,
      `Tanggal ${moment.utc(value).format('DD/MM/YYYY')} berada dalam periode terkunci "${period.name}"`
    );
  }
};

const findAccounts = (ids, site, session) =>
  Account.find({ _id: { $in: ids.map(oid) }, site, deleted: false })
    .setOptions({ autopopulate: false })
    .populate({ path: 'category', select: 'categoryID name', options: { autopopulate: false } })
    .session(session || null);

const isPostable = (account) => account && !account.isArchived && !isHeadAccount(account);

/** Account ids that hold an open (not closed) petty cash fund. */
const openFundAccountIds = async (site, session) => {
  const funds = await PettyCashFund.find({ site, status: { $ne: FUND_STATUS.CLOSED } }, { account: 1 }).session(
    session || null
  );
  return funds.map((f) => String(f.account));
};

/**
 * A Kas & Bank account that is not a petty cash fund account (used to fund or pay petty cash).
 * @returns {Promise<Account>}
 */
const assertBankAccount = async (accountId, site, session) => {
  const [account] = await findAccounts([accountId], site, session);
  if (!isPostable(account) || !account.isBankAndCash) {
    throw fail(
      httpStatus.BAD_REQUEST,
      ERROR_CODE.INVALID_BANK_ACCOUNT,
      'Akun bank tidak ditemukan, tidak aktif, atau bukan tipe Kas & Bank'
    );
  }
  if ((await openFundAccountIds(site, session)).includes(String(account._id))) {
    throw fail(httpStatus.BAD_REQUEST, ERROR_CODE.INVALID_BANK_ACCOUNT, 'Akun bank tidak boleh akun kas kecil');
  }
  return account;
};

/**
 * Account set in Settings > Pemetaan Akun for `key`.
 * @returns {Promise<ObjectId>}
 */
const mappedAccount = async (site, key, label, session, fallbackKey = null) => {
  const mapping = await AccountMapping.findOne({ site, key })
    .setOptions({ autopopulate: false })
    .session(session || null);
  if ((!mapping || !mapping.account) && fallbackKey) {
    return mappedAccount(site, fallbackKey, label, session);
  }
  if (!mapping || !mapping.account) {
    throw fail(
      httpStatus.BAD_REQUEST,
      ERROR_CODE.DEFAULT_ACCOUNT_NOT_CONFIGURED,
      `Akun "${label}" belum diatur di Pengaturan > Pemetaan Akun`
    );
  }
  return mapping.account;
};

/** Validate a mapped/snapshotted advance account before moving money or posting expenses. */
const assertAdvanceAccount = async (accountId, site, session) => {
  await assertPostableAccounts([accountId], { session });
  const [account] = await findAccounts([accountId], site, session);
  if (!isAdvanceAccount(account)) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Akun Uang Muka Karyawan harus akun piutang atau aktiva lancar lainnya yang aktif dan bisa diposting'
    );
  }
};

/**
 * Reject accounts that are not active, postable expense accounts.
 * @param {Array<string>} accountIds
 */
const assertExpenseAccounts = async (accountIds, site, session) => {
  const ids = [...new Set(accountIds.map(String))];
  const accounts = await findAccounts(ids, site, session);
  const accountById = new Map(accounts.map((a) => [String(a._id), a]));
  const invalid = ids.filter((id) => {
    const account = accountById.get(id);
    return !isPostable(account) || !account.category || !EXPENSE_CATEGORY_IDS.includes(account.category.categoryID);
  });
  if (invalid.length > 0) {
    throw fail(
      httpStatus.BAD_REQUEST,
      ERROR_CODE.INVALID_EXPENSE_ACCOUNT,
      'Akun beban tidak ditemukan, tidak aktif, atau bukan akun beban',
      invalid
    );
  }
};

/** Resolve expense and input VAT posting accounts at Finance verification, without recalculating receipts. */
const expensePostingLines = async (lines, site, session) => {
  await assertExpenseAccounts(
    lines.map((line) => toId(line.expenseAccount)),
    site,
    session
  );
  if (lines.some((line) => line.taxAmount > 0 && !line.tax)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'PPN masukan membutuhkan kode pajak');
  }
  const taxIds = [...new Set(lines.filter((line) => line.taxAmount > 0).map((line) => String(toId(line.tax))))];
  const taxes = await Tax.find({ _id: { $in: taxIds.map(oid) }, site })
    .setOptions({ autopopulate: false })
    .session(session);
  const byTax = new Map(taxes.map((tax) => [String(tax._id), toId(tax.purchaseAccount)]));
  if (taxIds.some((id) => !byTax.get(id))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pajak pertanggungjawaban belum punya akun PPN masukan');
  }
  const postingLines = lines.flatMap((line) => [
    ...(line.amount > 0 ? [{ account: toId(line.expenseAccount), debit: line.amount }] : []),
    ...(line.taxAmount > 0 ? [{ account: byTax.get(String(toId(line.tax))), debit: line.taxAmount }] : []),
  ]);
  await assertPostableAccounts(
    postingLines.map((line) => line.account),
    { session }
  );
  return postingLines;
};

/** Only a postable revenue account may receive bank or e-wallet interest. */
const assertIncomeAccount = async (accountId, site, session) => {
  const [account] = await findAccounts([accountId], site, session);
  if (!isPostable(account) || !account.category || !['PDP', 'PLN'].includes(account.category.categoryID)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Akun bunga harus akun pendapatan yang aktif');
  }
  return account;
};

/**
 * Validate expense lines and compute their tax. A tax code is only allowed when the document has a
 * tax invoice number (faktur pajak); without it VAT is part of the expense amount.
 * @param {Array<Object>} lines - { expenseAccountId, description, amount, taxId, tagIds }
 * @param {Object} ctx - { site, session, taxInvoiceNumber, allowMissingAccount }
 *   `allowMissingAccount`: lines may come without an expense account (cash advance settlements by staff;
 *   the custodian or Finance fills it in before the settlement becomes a voucher)
 * @returns {Promise<{ lines: Array<Object>, total: number }>}
 */
const buildExpenseLines = async (lines, { site, session, taxInvoiceNumber, allowMissingAccount = false }) => {
  if (!allowMissingAccount && lines.some((l) => !l.expenseAccountId)) {
    throw fail(httpStatus.BAD_REQUEST, ERROR_CODE.EXPENSE_ACCOUNT_REQUIRED, 'Akun beban wajib diisi di setiap baris');
  }
  await assertExpenseAccounts(
    lines.filter((l) => l.expenseAccountId).map((l) => l.expenseAccountId),
    site,
    session
  );

  const taxIds = [...new Set(lines.filter((l) => l.taxId).map((l) => String(l.taxId)))];
  if (taxIds.length > 0 && !taxInvoiceNumber) {
    throw fail(
      httpStatus.BAD_REQUEST,
      ERROR_CODE.TAX_INVOICE_REQUIRED,
      'Kode pajak hanya boleh dipakai jika ada nomor faktur pajak. Tanpa faktur, PPN masuk ke nominal beban.'
    );
  }
  if (taxInvoiceNumber && !taxIds.length) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Pilih kode pajak pembelian untuk faktur pajak agar PPN masukan tidak hilang'
    );
  }
  const taxes = await Tax.find({ _id: { $in: taxIds.map(oid) }, site })
    .setOptions({ autopopulate: false })
    .session(session || null);
  const taxById = new Map(taxes.map((t) => [String(t._id), t]));
  const missingTax = taxIds.find((id) => !taxById.has(id) || !taxById.get(id).purchaseAccount);
  if (missingTax) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Kode pajak tidak ditemukan atau belum punya akun pajak pembelian');
  }

  const built = lines.map((l, i) => {
    const tax = l.taxId ? taxById.get(String(l.taxId)) : null;
    const inclusive = !!tax && !!l.taxInclusive;
    const split = inclusive ? calc.splitInclusiveTax(l.amount, tax.rate) : null;
    let amount = calc.round2(l.amount);
    let taxAmount = tax ? calc.lineTax(amount, tax.rate) : 0;
    if (split) {
      amount = split.amount;
      taxAmount = split.taxAmount;
    }
    return {
      lineNo: i + 1,
      expenseAccount: l.expenseAccountId ? oid(l.expenseAccountId) : null,
      description: l.description || '',
      amount,
      tax: tax ? tax._id : null,
      taxAmount,
      taxInclusive: inclusive,
      tags: (l.tagIds || []).map(oid),
    };
  });
  const total = calc.sumMoney(built.map((l) => l.amount + l.taxAmount));
  return { lines: built, total };
};

/**
 * Segregation of duties: two roles in a flow must be different people, unless the fund allows a single
 * user to hold them (every such use is audited).
 */
const assertDifferentUsers = async (fund, firstUserId, secondUserId, message, ctx) => {
  if (!sameId(firstUserId, secondUserId)) return;
  if (!fund.singleUserOverride) {
    throw fail(httpStatus.FORBIDDEN, ERROR_CODE.SOD_VIOLATION, message);
  }
  await audit(
    {
      site: fund.site,
      entityType: 'FUND',
      entityId: fund._id,
      action: 'SOD_OVERRIDE',
      reason: message,
    },
    ctx
  );
};

const assertStatus = (doc, allowed, label) => {
  if (!allowed.includes(doc.status)) {
    throw fail(
      httpStatus.CONFLICT,
      ERROR_CODE.INVALID_STATE_TRANSITION,
      `${label} berstatus ${doc.status} sehingga aksi ini tidak bisa dilakukan`
    );
  }
};

const sumBy = async (Model, match, field, session) => {
  const rows = await Model.aggregate([{ $match: match }, { $group: { _id: '$fund', total: { $sum: field } } }]).session(
    session || null
  );
  return new Map(rows.map((r) => [String(r._id), calc.round2(r.total)]));
};

/**
 * Real-time amounts per fund that are not cached on the fund document.
 * @param {Array<ObjectId>} fundIds
 * @returns {Promise<Map<string, Object>>}
 */
const fundAmounts = async (fundIds, session) => {
  const ids = fundIds.map(oid);
  const [reservedVoucher, pendingVoucher, reservedAdvance, outstandingAdvance, variance, pocketAdjustments] =
    await Promise.all([
      sumBy(
        PettyCashVoucher,
        { fund: { $in: ids }, deleted: false, status: VOUCHER_STATUS.PENDING_APPROVAL },
        '$totalAmount',
        session
      ),
      sumBy(
        PettyCashVoucher,
        {
          fund: { $in: ids },
          deleted: false,
          status: {
            $in: [
              VOUCHER_STATUS.PENDING_FINANCE_VERIFICATION,
              VOUCHER_STATUS.FINANCE_RETURNED,
              VOUCHER_STATUS.PENDING_REIMBURSE,
              VOUCHER_STATUS.IN_REIMBURSEMENT,
            ],
          },
        },
        '$totalAmount',
        session
      ),
      sumBy(
        PettyCashAdvance,
        { fund: { $in: ids }, deleted: false, status: { $in: ADVANCE_RESERVED_STATUSES } },
        '$amount',
        session
      ),
      sumBy(
        PettyCashAdvance,
        { fund: { $in: ids }, deleted: false, status: { $in: ADVANCE_OUTSTANDING_STATUSES } },
        { $subtract: ['$amount', '$cashSettledNet'] },
        session
      ),
      sumBy(
        PettyCashCashBook,
        { fund: { $in: ids }, type: CASH_BOOK_TYPE.VARIANCE_ADJUSTMENT, settledByReimbursement: null },
        { $cond: [{ $eq: ['$direction', DIRECTION.IN] }, '$amount', { $multiply: ['$amount', -1] }] },
        session
      ),
      sumBy(
        PettyCashCashBook,
        {
          fund: { $in: ids },
          type: {
            $in: [CASH_BOOK_TYPE.POCKET_ADMIN_FEE, CASH_BOOK_TYPE.POCKET_INTEREST, CASH_BOOK_TYPE.POCKET_INTEREST_SWEEP],
          },
          settledByReimbursement: null,
        },
        { $cond: [{ $eq: ['$direction', DIRECTION.OUT] }, '$amount', { $multiply: ['$amount', -1] }] },
        session
      ),
    ]);
  return new Map(
    ids.map((id) => {
      const key = String(id);
      return [
        key,
        {
          reservedAmount: calc.round2((reservedVoucher.get(key) || 0) + (reservedAdvance.get(key) || 0)),
          pendingVoucherAmount: pendingVoucher.get(key) || 0,
          pendingPocketAdjustment: pocketAdjustments.get(key) || 0,
          outstandingAdvanceAmount: outstandingAdvance.get(key) || 0,
          unsettledVariance: variance.get(key) || 0,
        },
      ];
    })
  );
};

/** Balances of one fund (see `calc.fundBalances`). */
const fundBalances = async (fund, session) => {
  const amounts = (await fundAmounts([fund._id], session)).get(String(fund._id));
  return calc.fundBalances({
    pagu: fund.pagu,
    cashBalance: fund.cashBalance,
    warningThresholdPct: fund.warningThresholdPct,
    ...amounts,
  });
};

/**
 * Reject when `amount` is more than the cash that can still be handed out.
 * @param {number} [alreadyReserved=0] - part of `amount` that is already counted as reserved
 */
const assertAvailable = async (fund, amount, session, alreadyReserved = 0) => {
  const balances = await fundBalances(fund, session);
  const available = calc.round2(balances.availableCash + alreadyReserved);
  if (calc.round2(amount) > available) {
    throw fail(
      httpStatus.BAD_REQUEST,
      ERROR_CODE.INSUFFICIENT_BALANCE,
      `Nominal melebihi kas tersedia (Rp${available.toLocaleString('id-ID')})`,
      { availableCash: available }
    );
  }
  return balances;
};

/**
 * Whether a user may request or receive a cash advance (checked across all funds of the site).
 * @returns {Promise<{ isBlocked: boolean, reasons: Array<Object>, overdueAdvances: Array<Object>, restriction: Object|null }>}
 */
const advanceRestriction = async (site, userId, session) => {
  const now = new Date();
  const [restriction, overdueAdvances] = await Promise.all([
    PettyCashUserRestriction.findOne({ site, user: userId }).session(session || null),
    PettyCashAdvance.find(
      { site, requester: userId, status: ADVANCE_STATUS.DISBURSED, dueAt: { $lt: now } },
      { advanceNumber: 1, amount: 1, dueAt: 1, fund: 1 }
    ).session(session || null),
  ]);
  const reasons = [];
  if (restriction && restriction.isBlocked) {
    reasons.push({ type: 'MANUAL', reason: restriction.blockReason, since: restriction.blockedAt });
  }
  const overrideActive = restriction && restriction.overdueOverrideUntil && restriction.overdueOverrideUntil > now;
  if (overdueAdvances.length > 0 && !overrideActive) {
    reasons.push({
      type: 'OVERDUE',
      reason: 'Bukti bayar kasbon belum diupload melewati batas waktu',
      advances: overdueAdvances.map((a) => a.advanceNumber),
    });
  }
  return { isBlocked: reasons.length > 0, reasons, overdueAdvances, restriction };
};

const assertNotBlocked = async (site, userId, session) => {
  const status = await advanceRestriction(site, userId, session);
  if (status.isBlocked) {
    const reason = status.reasons
      .map((r) =>
        r.type === 'MANUAL' ? `diblokir manual (${r.reason || '-'})` : `kasbon terlambat ${r.advances.join(', ')}`
      )
      .join('; ');
    throw fail(
      httpStatus.FORBIDDEN,
      ERROR_CODE.USER_BLOCKED,
      `User tidak bisa mengajukan kasbon: ${reason}`,
      status.reasons
    );
  }
};

const userName = async (userId, session) => {
  const user = await User.findById(userId, { name: 1 })
    .setOptions({ autopopulate: false })
    .session(session || null);
  return user ? user.name : '';
};

/** Whether the logged-in user has `method` on `menuId` (super admin always has). */
const hasRight = (user, menuId, method) =>
  user.role === 'superadmin' ||
  (user.mergedPermissions || []).some((e) => e.menu && e.menu.menuId === menuId && e[method] === true);

/**
 * Approval of petty cash documents goes through the shared approval engine (`approval.engine.js`); who approves
 * each step is set in Settings > Alur Persetujuan (rules `PETTY_CASH_*`, see `approval.catalog.js`). Documents have
 * `approvalPlan`, `approvalStage` and `approvals`; the cash advance has a second set for the Finance verification
 * of its settlement (`PHASE.VERIFY`). Separation of duties stays petty cash's own (`assertDifferentUsers`, per fund
 * with `singleUserOverride`), so the engine's own check is switched off.
 */
const ENGINE_OPTIONS = { segregation: false };

/** Field names of the second approval phase of a cash advance (Finance verification). */
const PHASE = {
  VERIFY: { plan: 'verifyPlan', stage: 'verifyStage', approvals: 'verifications' },
};

/** The document as the engine sees it: the fields of `phase` under the engine's names (the document itself when none). */
const phaseOf = (doc, phase) => {
  if (!phase) return doc;
  const field = (name) => ({
    get: () => doc[phase[name]],
    set: (value) => {
      // eslint-disable-next-line no-param-reassign
      doc[phase[name]] = value;
    },
    enumerable: true,
  });
  return Object.defineProperties(
    { createdBy: doc.requester },
    { approvalPlan: field('plan'), approvalStage: field('stage'), approvals: field('approvals') }
  );
};

/**
 * Send a document for approval: it keeps the plan of its rule (levels that apply to `amount`) and waits for the
 * first level. Does not save.
 * @param {Document} doc
 * @param {string} key - step key of `approval.catalog.js`
 * @param {number} [amount]
 * @throws {ApiError} 400 when the rule has no approvers
 */
const submitForApproval = async (doc, key, amount, phase) => {
  const plan = await approvalService.getPlanFor(doc.site, key, amount);
  engine.submitForApproval(phaseOf(doc, phase), plan);
};

/** Names of the roles the waiting level asks for. */
const waitingFor = (view) => {
  const level = view.approvalPlan[view.approvalStage];
  const names = level.roles.map((r) => r.name).filter(Boolean);
  return names.length > 0 ? names.join(' atau ') : level.name || 'role yang ditentukan';
};

/** Only a holder of a role of the waiting level may approve or reject at that level. */
const assertApprovalLevel = (doc, actor, phase) => {
  const view = phaseOf(doc, phase);
  if (view.approvalStage === null || view.approvalStage === undefined) {
    throw fail(httpStatus.CONFLICT, ERROR_CODE.INVALID_STATE_TRANSITION, 'Dokumen tidak sedang menunggu persetujuan');
  }
  if (!engine.openRoleFor(view, actor)) {
    throw fail(
      httpStatus.FORBIDDEN,
      ERROR_CODE.APPROVAL_LEVEL_FORBIDDEN,
      `Dokumen ini sedang menunggu persetujuan ${waitingFor(view)}`,
      { approvalStage: view.approvalStage }
    );
  }
};

/**
 * Give the waiting approval level of a document. Each level must be a different person, and not one of
 * `excluded` (the people who made the document).
 * @param {Document} doc - waiting for approval
 * @param {PettyCashFund} fund
 * @param {Array<[userId, message]>} excluded
 * @param {Object} ctx - { actor, session }
 * @returns {Promise<boolean>} true when this was the last level
 */
const recordApproval = async (doc, fund, excluded, ctx, phase) => {
  assertApprovalLevel(doc, ctx.actor, phase);
  // eslint-disable-next-line no-restricted-syntax
  for (const [userId, message] of excluded) {
    // eslint-disable-next-line no-await-in-loop
    await assertDifferentUsers(fund, userId, ctx.actor.id, message, ctx);
  }
  // eslint-disable-next-line no-restricted-syntax
  for (const approval of phaseOf(doc, phase).approvals || []) {
    // eslint-disable-next-line no-await-in-loop
    await assertDifferentUsers(
      fund,
      approval.by,
      ctx.actor.id,
      'Setiap tahap persetujuan harus oleh orang yang berbeda',
      ctx
    );
  }
  return engine.recordApproval(phaseOf(doc, phase), ctx.actor, undefined, ENGINE_OPTIONS);
};

/** Stop the waiting approval: nothing waits any more and the earlier approvals are cleared. The caller sets the status. */
const recordRejection = (doc, reason, ctx, phase) => {
  assertApprovalLevel(doc, ctx.actor, phase);
  engine.recordRejection(phaseOf(doc, phase), ctx.actor, reason, ENGINE_OPTIONS);
};

/** Whether the user can approve or reject the document now (for the buttons of the frontend). */
const canDecide = (doc, actor, phase, excluded = []) =>
  approvalPolicy.canDecide(phaseOf(doc, phase), actor, doc.fund, excluded);

/** The JSON of a document with `canDecide` for the user (and `canVerify` for the verification phase of an advance). */
const withApprovalView = (doc, actor, extra = {}, excluded = []) => ({
  ...doc.toJSON(),
  canDecide: canDecide(doc, actor, undefined, excluded),
  ...extra,
});

/** Group journal lines per account (net), so an account is updated once per journal. */
const netByAccount = (lines) => {
  const byAccount = new Map();
  lines.forEach((l) => {
    const key = String(l.account);
    const current = byAccount.get(key) || { account: l.account, description: l.description, net: 0 };
    current.net = calc.round2(current.net + (l.debit || 0) - (l.credit || 0));
    byAccount.set(key, current);
  });
  return [...byAccount.values()]
    .filter((l) => l.net !== 0)
    .map((l) => ({
      account: l.account,
      description: l.description,
      debit: l.net > 0 ? l.net : 0,
      credit: l.net < 0 ? -l.net : 0,
    }));
};

/**
 * Post a journal created by petty cash. `sourceType` marks it so it shows in bank reconciliation as a
 * petty cash document and cannot be created or voided from the manual journal screens.
 * @param {Object} params - { site, date, lines, notes, sourceType, sourceId }
 * @param {Object} ctx - { session, actor }
 * @returns {Promise<JournalTransaction>}
 */
const postJournal = async ({ site, date, lines, notes, sourceType, sourceId }, { session, actor }) => {
  await assertPostableAccounts(
    lines.map((line) => line.account),
    { session }
  );
  const transactionDetail = netByAccount(lines);
  if (!calc.isBalanced(transactionDetail)) {
    throw fail(httpStatus.INTERNAL_SERVER_ERROR, ERROR_CODE.UNBALANCED_JOURNAL, 'Jurnal tidak seimbang');
  }
  // required here (not at the top) because the journal service checks petty cash funds itself
  // eslint-disable-next-line global-require
  const journalService = require('../journal/journal.service');
  return journalService.createJournalTransaction(
    { site, transactionDate: dateStr(date), transactionDetail, notes, sourceType, sourceId },
    session,
    actor ? actor.id : null
  );
};

/** Only the custodian of the fund holds its cash. */
const assertCustodian = (fund, actor) => {
  if (!sameId(fund.custodian, actor.id) && actor.role !== 'superadmin') {
    throw fail(httpStatus.FORBIDDEN, ERROR_CODE.NOT_CUSTODIAN, 'Aksi ini hanya untuk kasir (custodian) kas kecil ini');
  }
};

const USER_SELECT = 'name email';
const ACCOUNT_SELECT = 'accountNumber name';
const populateUser = (path) => ({ path, select: USER_SELECT, options: { autopopulate: false } });
const populateAccount = (path) => ({ path, select: ACCOUNT_SELECT, options: { autopopulate: false } });
const populateFund = { path: 'fund', select: 'code name custodian singleUserOverride', options: { autopopulate: false } };

/** Pagination options from a query (`page`, `limit`, `sortBy`). */
const pageOptions = (query, defaultSort = 'createdAt:desc') => ({
  page: query.page,
  limit: Math.min(Number(query.limit) || 25, 100),
  sortBy: query.sortBy || defaultSort,
});

/** `{ $gte, $lte }` for `from`/`to` (YYYY-MM-DD) or undefined. */
const dateRange = (from, to) => {
  if (!from && !to) return undefined;
  return { ...(from && { $gte: toDate(from) }), ...(to && { $lte: toDate(to) }) };
};

module.exports = {
  fail,
  postJournal,
  assertCustodian,
  populateUser,
  populateAccount,
  populateFund,
  pageOptions,
  dateRange,
  toId,
  sameId,
  oid,
  runInTransaction,
  lockFund,
  readFund,
  assertFundActive,
  pocketsOf,
  findPocket,
  pocketFilter,
  appendCashBook,
  unsettledVarianceByPocket,
  today,
  toDate,
  dateStr,
  nextNumber,
  audit,
  assertDateAllowed,
  findAccounts,
  isPostable,
  openFundAccountIds,
  assertBankAccount,
  mappedAccount,
  assertAdvanceAccount,
  expensePostingLines,
  assertExpenseAccounts,
  assertIncomeAccount,
  buildExpenseLines,
  assertDifferentUsers,
  assertStatus,
  fundAmounts,
  fundBalances,
  assertAvailable,
  advanceRestriction,
  assertNotBlocked,
  userName,
  hasRight,
  PHASE,
  submitForApproval,
  assertApprovalLevel,
  recordApproval,
  recordRejection,
  canDecide,
  withApprovalView,
  netByAccount,
};
