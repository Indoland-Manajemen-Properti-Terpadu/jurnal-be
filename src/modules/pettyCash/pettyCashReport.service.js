const moment = require('moment-timezone');
const { Account } = require('../account/account.model');
const { PettyCashFund } = require('./pettyCashFund.model');
const { PettyCashVoucher } = require('./pettyCashVoucher.model');
const { PettyCashAdvance } = require('./pettyCashAdvance.model');
const { PettyCashCashBook } = require('./pettyCashCashBook.model');
const { PettyCashAuditLog } = require('./pettyCashSupport.model');
const common = require('./pettyCash.common');
const calc = require('./pettyCash.calc');
const { expectedFundGl } = require('./pettyCashAdvance.accounting');
const { roundMoney } = require('../../utils/money');
const settingService = require('../setting/setting.service');
const {
  ADVANCE_OUTSTANDING_STATUSES,
  ADVANCE_STATUS,
  APP_TIMEZONE,
  DIRECTION,
  FUND_STATUS,
  VOUCHER_STATUS,
} = require('./pettyCash.constant');

const PENDING_STATUSES = [
  VOUCHER_STATUS.PENDING_FINANCE_VERIFICATION,
  VOUCHER_STATUS.FINANCE_RETURNED,
  VOUCHER_STATUS.PENDING_REIMBURSE,
  VOUCHER_STATUS.IN_REIMBURSEMENT,
];

const AGING_BUCKETS = [
  { key: '0-7', max: 7 },
  { key: '8-14', max: 14 },
  { key: '15-30', max: 30 },
  { key: '>30', max: Infinity },
];

const ageInDays = (date, asOf) => moment.utc(asOf).diff(moment.utc(common.dateStr(date)), 'days');

/**
 * Vouchers not yet replenished, with their age (days since the voucher date).
 * @param {Object} query - { fundId, asOf }
 */
const getPendingVouchers = async (site, query) => {
  const asOf = query.asOf || common.today();
  const filter = { site, deleted: false, status: { $in: PENDING_STATUSES }, transactionDate: { $lte: common.toDate(asOf) } };
  if (query.fundId) filter.fund = query.fundId;
  const vouchers = await PettyCashVoucher.find(filter, {
    voucherNumber: 1,
    fund: 1,
    transactionDate: 1,
    beneficiary: 1,
    totalAmount: 1,
    status: 1,
  })
    .populate(common.populateFund)
    .sort({ transactionDate: 1 });

  const summary = Object.fromEntries(AGING_BUCKETS.map((b) => [b.key, { count: 0, amount: 0 }]));
  const items = vouchers.map((v) => {
    const age = ageInDays(v.transactionDate, asOf);
    const bucket = AGING_BUCKETS.find((b) => age <= b.max).key;
    summary[bucket].count += 1;
    summary[bucket].amount = calc.round2(summary[bucket].amount + v.totalAmount);
    return { ...v.toJSON(), ageDays: age, agingBucket: bucket };
  });
  return { asOf, summary, total: calc.sumMoney(items.map((i) => i.totalAmount)), items };
};

/**
 * Expenses per account (or per tag / month) of vouchers in a date range, voided and draft vouchers excluded.
 * @param {Object} query - { fundId, from, to, groupBy: 'account' | 'tag' | 'month' }
 */
const getExpenseSummary = async (site, query) => {
  const match = {
    site: common.oid(site),
    deleted: false,
    status: { $in: [...PENDING_STATUSES, VOUCHER_STATUS.REIMBURSED] },
  };
  if (query.fundId) match.fund = common.oid(query.fundId);
  const range = common.dateRange(query.from, query.to);
  if (range) match.transactionDate = range;

  const groupBy = query.groupBy || 'account';
  const pipeline = [{ $match: match }, { $unwind: '$lines' }];
  let key = '$lines.expenseAccount';
  if (groupBy === 'tag') {
    pipeline.push({ $unwind: { path: '$lines.tags', preserveNullAndEmptyArrays: true } });
    key = '$lines.tags';
  }
  if (groupBy === 'month') key = { $dateToString: { format: '%Y-%m', date: '$transactionDate' } };
  pipeline.push(
    {
      $group: {
        _id: key,
        amount: { $sum: '$lines.amount' },
        taxAmount: { $sum: '$lines.taxAmount' },
        lineCount: { $sum: 1 },
      },
    },
    { $sort: { amount: -1 } }
  );
  const rows = await PettyCashVoucher.aggregate(pipeline);

  let labels = new Map();
  if (groupBy === 'account') {
    const accounts = await Account.find({ _id: { $in: rows.map((r) => r._id) } }, { accountNumber: 1, name: 1 }).setOptions({
      autopopulate: false,
    });
    labels = new Map(accounts.map((a) => [String(a._id), `${a.accountNumber} - ${a.name}`]));
  }
  if (groupBy === 'tag') {
    // eslint-disable-next-line global-require
    const { Tag } = require('../tag/tag.model');
    const tags = await Tag.find({ _id: { $in: rows.filter((r) => r._id).map((r) => r._id) } }, { name: 1 }).setOptions({
      autopopulate: false,
    });
    labels = new Map(tags.map((t) => [String(t._id), t.name]));
  }

  const items = rows.map((r) => ({
    key: r._id ? String(r._id) : null,
    label: groupBy === 'month' ? r._id : labels.get(String(r._id)) || (r._id ? String(r._id) : 'Tanpa tag'),
    amount: calc.round2(r.amount),
    taxAmount: calc.round2(r.taxAmount),
    lineCount: r.lineCount,
  }));
  return {
    groupBy,
    from: query.from || null,
    to: query.to || null,
    total: calc.sumMoney(items.map((i) => i.amount)),
    totalTax: calc.sumMoney(items.map((i) => i.taxAmount)),
    items,
  };
};

/**
 * Cash advance history per user: how many, how much, still open, overdue, and settled late.
 * @param {Object} query - { fundId, requesterId, from, to }
 */
const getAdvanceSummaryByUser = async (site, query) => {
  const match = { site: common.oid(site), deleted: false };
  if (query.fundId) match.fund = common.oid(query.fundId);
  if (query.requesterId) match.requester = common.oid(query.requesterId);
  const range = common.dateRange(query.from, query.to);
  if (range) match.createdAt = range;
  const now = new Date();

  const rows = await PettyCashAdvance.aggregate([
    { $match: match },
    {
      $group: {
        _id: '$requester',
        requesterName: { $last: '$requesterName' },
        totalCount: { $sum: 1 },
        totalAmount: {
          $sum: { $cond: [{ $in: ['$status', [ADVANCE_STATUS.REJECTED, ADVANCE_STATUS.CANCELLED]] }, 0, '$amount'] },
        },
        outstandingCount: { $sum: { $cond: [{ $in: ['$status', ADVANCE_OUTSTANDING_STATUSES] }, 1, 0] } },
        outstandingAmount: {
          $sum: {
            $cond: [{ $in: ['$status', ADVANCE_OUTSTANDING_STATUSES] }, { $subtract: ['$amount', '$cashSettledNet'] }, 0],
          },
        },
        overdueCount: {
          $sum: { $cond: [{ $and: [{ $eq: ['$status', ADVANCE_STATUS.DISBURSED] }, { $lt: ['$dueAt', now] }] }, 1, 0] },
        },
        settledLateCount: {
          $sum: {
            $cond: [
              { $and: [{ $ne: ['$settlement.submittedAt', null] }, { $gt: ['$settlement.submittedAt', '$dueAt'] }] },
              1,
              0,
            ],
          },
        },
        receivableAmount: { $sum: '$receivableAmount' },
        lastAdvanceAt: { $max: '$createdAt' },
      },
    },
    { $sort: { outstandingAmount: -1, requesterName: 1 } },
  ]);

  const restrictions = await Promise.all(rows.map((r) => common.advanceRestriction(site, r._id)));
  return rows.map((r, i) => ({
    requesterId: String(r._id),
    requesterName: r.requesterName,
    totalCount: r.totalCount,
    totalAmount: calc.round2(r.totalAmount),
    outstandingCount: r.outstandingCount,
    outstandingAmount: calc.round2(r.outstandingAmount),
    overdueCount: r.overdueCount,
    settledLateCount: r.settledLateCount,
    receivableAmount: calc.round2(r.receivableAmount),
    lastAdvanceAt: r.lastAdvanceAt,
    isBlocked: restrictions[i].isBlocked,
    blockReasons: restrictions[i].reasons,
  }));
};

/**
 * Before moving the lock date: vouchers not replenished up to `date` and advances still out, per fund.
 * Some advance vouchers are already posted; the existing policy still requires every item to be settled.
 * @param {string} date - YYYY-MM-DD
 */
const getPeriodEndCheck = async (site, date) => {
  const until = common.toDate(date);
  const endOfDay = moment.tz(date, APP_TIMEZONE).endOf('day').toDate();
  const [vouchers, advances] = await Promise.all([
    PettyCashVoucher.find({ site, deleted: false, status: { $in: PENDING_STATUSES }, transactionDate: { $lte: until } })
      .populate(common.populateFund)
      .sort({ transactionDate: 1 }),
    PettyCashAdvance.find({
      site,
      deleted: false,
      status: { $in: ADVANCE_OUTSTANDING_STATUSES },
      disbursedAt: { $lte: endOfDay },
    }).populate(common.populateFund),
  ]);

  const byFund = new Map();
  const groupOf = (fund) => {
    const key = String(fund._id);
    if (!byFund.has(key)) {
      byFund.set(key, {
        fund: { id: key, code: fund.code, name: fund.name },
        vouchers: [],
        voucherTotal: 0,
        advances: [],
        advanceTotal: 0,
      });
    }
    return byFund.get(key);
  };
  vouchers.forEach((v) => {
    const group = groupOf(v.fund);
    group.vouchers.push({
      id: v.id,
      voucherNumber: v.voucherNumber,
      transactionDate: v.transactionDate,
      totalAmount: v.totalAmount,
      status: v.status,
    });
    group.voucherTotal = calc.round2(group.voucherTotal + v.totalAmount);
  });
  advances.forEach((a) => {
    const group = groupOf(a.fund);
    const outstanding = calc.advanceOutstanding(a.amount, a.cashSettledNet);
    group.advances.push({
      id: a.id,
      advanceNumber: a.advanceNumber,
      requesterName: a.requesterName,
      outstanding,
      dueAt: a.dueAt,
      status: a.status,
    });
    group.advanceTotal = calc.round2(group.advanceTotal + outstanding);
  });

  const funds = [...byFund.values()].map((g) => ({
    ...g,
    // vouchers still waiting must be replenished before closing; vouchers already in a reimbursement can only be finished
    suggestedAction: g.vouchers.some((v) => v.status === VOUCHER_STATUS.PENDING_REIMBURSE)
      ? 'REIMBURSE'
      : 'FINISH_REIMBURSEMENT',
  }));
  return {
    date,
    hasOpenItems: funds.length > 0,
    voucherTotal: calc.sumMoney(funds.map((f) => f.voucherTotal)),
    advanceTotal: calc.sumMoney(funds.map((f) => f.advanceTotal)),
    funds,
  };
};

/**
 * Integrity check per open fund: GL reflects posted advances/expenses, the cached cash balance
 * equals the cash book, the pockets add up to it, and the imprest invariant holds.
 */
const getReconciliation = async (site) => {
  const precision = await settingService.getDecimalPrecision(site);
  const funds = await PettyCashFund.find({ site, status: { $ne: FUND_STATUS.CLOSED } }).populate(
    common.populateAccount('account')
  );
  const accounts = await Account.find({ _id: { $in: funds.map((f) => common.toId(f.account)) } }, { amount: 1 }).setOptions({
    autopopulate: false,
  });
  const glById = new Map(accounts.map((a) => [String(a._id), calc.round2(a.amount)]));
  const amounts = await common.fundAmounts(funds.map((f) => f._id));
  const [postedAdvances, postedVouchers] = await Promise.all([
    PettyCashAdvance.find({
      site,
      fund: { $in: funds.map((f) => f._id) },
      status: { $in: ADVANCE_OUTSTANDING_STATUSES },
      disbursementJournal: { $ne: null },
    }).select('fund amount cashSettledNet'),
    PettyCashVoucher.find({
      site,
      fund: { $in: funds.map((f) => f._id) },
      status: { $in: PENDING_STATUSES },
      expenseJournal: { $ne: null },
    }).select('fund totalAmount'),
  ]);
  const postedByFund = new Map(funds.map((fund) => [String(fund._id), { postedAdvanceAmount: 0, postedVoucherAmount: 0 }]));
  postedAdvances.forEach((advance) => {
    const posted = postedByFund.get(String(advance.fund));
    posted.postedAdvanceAmount += calc.advanceOutstanding(advance.amount, advance.cashSettledNet);
  });
  postedVouchers.forEach((voucher) => {
    const posted = postedByFund.get(String(voucher.fund));
    posted.postedVoucherAmount += voucher.totalAmount;
  });
  const sums = await PettyCashCashBook.aggregate([
    { $match: { fund: { $in: funds.map((f) => f._id) } } },
    {
      $group: {
        _id: '$fund',
        total: { $sum: { $cond: [{ $eq: ['$direction', DIRECTION.IN] }, '$amount', { $multiply: ['$amount', -1] }] } },
      },
    },
  ]);
  const cashBookById = new Map(sums.map((s) => [String(s._id), calc.round2(s.total)]));

  return funds.map((fund) => {
    const key = String(fund._id);
    const glBalance = glById.get(String(common.toId(fund.account))) || 0;
    const cashBook = cashBookById.get(key) || 0;
    const balances = calc.fundBalances({
      pagu: fund.pagu,
      cashBalance: fund.cashBalance,
      warningThresholdPct: fund.warningThresholdPct,
      ...amounts.get(key),
    });
    const pockets = common.pocketsOf(fund);
    const pocketDifference = calc.round2(calc.sumMoney(pockets.map((p) => p.balance)) - fund.cashBalance);
    const expectedGlBalance = expectedFundGl({ ...balances, ...postedByFund.get(key) });
    const glDifference = calc.round2(glBalance - expectedGlBalance);
    const result = {
      fund: { id: key, code: fund.code, name: fund.name, account: fund.account },
      precision,
      pagu: fund.pagu,
      glBalance,
      expectedGlBalance,
      ...postedByFund.get(key),
      glDifference,
      cashBalance: fund.cashBalance,
      cashBookBalance: cashBook,
      cashBookDifference: calc.round2(cashBook - fund.cashBalance),
      // the pockets must add up to the fund's cash book balance
      pockets,
      pocketDifference,
      isImprestBalanced: balances.isBalanced,
      isOk:
        glDifference === 0 &&
        calc.round2(cashBook - fund.cashBalance) === 0 &&
        pocketDifference === 0 &&
        balances.isBalanced,
      ...balances,
    };
    return {
      ...Object.fromEntries(
        Object.entries(result).map(([name, value]) => [
          name,
          typeof value === 'number' && !['precision', 'availableCashRatio'].includes(name)
            ? roundMoney(value, precision)
            : value,
        ])
      ),
      pockets: pockets.map((pocket) => ({ ...pocket, balance: roundMoney(pocket.balance, precision) })),
    };
  });
};

/**
 * @param {Object} query - { entityType, entityId, action, page, limit, sortBy }
 */
const getAuditLogs = async (site, query) => {
  const filter = { site };
  if (query.entityType) filter.entityType = query.entityType;
  if (query.entityId) filter.entityId = query.entityId;
  if (query.action) filter.action = query.action;
  return PettyCashAuditLog.paginate(filter, {
    ...common.pageOptions(query),
    populate: [common.populateUser('performedBy')],
  });
};

module.exports = {
  getPendingVouchers,
  getExpenseSummary,
  getAdvanceSummaryByUser,
  getPeriodEndCheck,
  getReconciliation,
  getAuditLogs,
};
