// Exercise report services with historical opening and closing journals, without a database.
jest.mock('mongoose', () => ({
  Types: {
    ObjectId: function ObjectId(value) {
      this.toString = () => value;
    },
  },
}));
jest.mock('../../../src/modules/journal/journal.model', () => ({
  JournalTransaction: { find: jest.fn(), aggregate: jest.fn(), collection: { find: jest.fn() } },
}));
jest.mock('../../../src/modules/journal/journalDetail.model', () => ({
  JournalTransactionDetail: { aggregate: jest.fn(), find: jest.fn(), collection: { find: jest.fn() } },
}));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { find: jest.fn() } }));
jest.mock('../../../src/modules/categoryAccount/categoryAccount.model', () => ({ CategoryAccount: { find: jest.fn() } }));
jest.mock('../../../src/modules/accountingPeriod/accountingPeriod.model', () => ({
  AccountingPeriod: { findOne: jest.fn() },
}));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getReportNumberFormat: jest.fn() }));
jest.mock('../../../src/config/config', () => ({}));
jest.mock('../../../src/modules/companyProfile/companyProfile.model', () => ({
  CompanyProfile: { findOne: () => ({ lean: async () => ({ is_profit: true }) }) },
}));

const { JournalTransaction } = require('../../../src/modules/journal/journal.model');
const { JournalTransactionDetail } = require('../../../src/modules/journal/journalDetail.model');
const { Account } = require('../../../src/modules/account/account.model');
const { CategoryAccount } = require('../../../src/modules/categoryAccount/categoryAccount.model');
const { AccountingPeriod } = require('../../../src/modules/accountingPeriod/accountingPeriod.model');
const settingService = require('../../../src/modules/setting/setting.service');
const { getGeneralLedger } = require('../../../src/modules/generalLedger/generalLedger.service');
const { getTrialBalance } = require('../../../src/modules/trialBalance/trialBalance.service');
const { getProfitLoss, getNetProfit } = require('../../../src/modules/profitLoss/profitLoss.service');

const query = (value) => ({
  setOptions() {
    return this;
  },
  select() {
    return this;
  },
  session() {
    return this;
  },
  sort() {
    return this;
  },
  populate() {
    return this;
  },
  lean: async () => value,
});
const matches = (row, filter) =>
  Object.entries(filter).every(([key, expected]) => {
    if (key === '$nor') return !expected.some((part) => matches(row, part));
    if (key === '$or') return expected.some((part) => matches(row, part));
    const actual = row[key];
    if (
      !expected ||
      typeof expected !== 'object' ||
      expected instanceof Date ||
      expected.toString !== Object.prototype.toString
    ) {
      return String(actual) === String(expected);
    }
    return Object.entries(expected).every(([op, value]) => {
      if (op === '$in') return value.some((v) => [].concat(actual).some((item) => String(v) === String(item)));
      if (op === '$nin') return value.every((v) => String(v) !== String(actual));
      if (op === '$ne') return actual !== value;
      if (op === '$gte') return actual >= value;
      if (op === '$gt') return actual > value;
      if (op === '$lte') return actual <= value;
      if (op === '$lt') return actual < value;
      throw new Error(`Unsupported fixture operator ${op}`);
    });
  });
let journals;
let details;
const accounts = [
  { _id: 'cash', accountNumber: '1-10001', name: 'Cash', subAccount: [], category: { categoryID: 'KB', isDebit: true } },
  {
    _id: 'equity',
    accountNumber: '3-10000',
    name: 'Equity',
    subAccount: [],
    category: { categoryID: 'EKU', isDebit: false },
  },
  {
    _id: 'cleared',
    accountNumber: '1-10101',
    name: 'Cleared',
    subAccount: [],
    category: { categoryID: 'AR', isDebit: true },
  },
];
const date = (value) => new Date(`${value}T00:00:00+07:00`);
const addJournal = (
  id,
  amount,
  status,
  transactionType = 'OPENING_BALANCE',
  transactionDate = '2026-01-01',
  account = 'cash'
) => {
  const reversal = status === 'REVERSAL';
  const rows = [
    { _id: `${id}-d`, account, debit: reversal ? 0 : amount, credit: reversal ? amount : 0 },
    { _id: `${id}-c`, account: 'equity', debit: reversal ? amount : 0, credit: reversal ? 0 : amount },
  ].map((row) => ({
    ...row,
    site: 'site',
    deleted: false,
    transactionType,
    transactionDate: date(transactionDate),
    createdAt: date(transactionDate),
  }));
  details.push(...rows);
  journals.push({
    _id: id,
    site: 'site',
    deleted: false,
    status,
    transactionType,
    transactionDate: date(transactionDate),
    transactionNumber: journals.length + 1,
    sourceType: transactionType === 'OPENING_BALANCE' && !reversal ? 'OPENING_BALANCE' : null,
    transactionDetail: rows.map((row) => row._id),
  });
};
const aggregate = (source, pipeline) => {
  const rows = source.filter((row) => matches(row, pipeline[0].$match));
  const group = pipeline.find((stage) => stage.$group)?.$group;
  if (group) {
    const result = new Map();
    rows.forEach((row) => {
      const id = row[group._id.slice(1)];
      if (!result.has(id)) result.set(id, { _id: id, debit: 0, credit: 0, lines: 0, count: 0 });
      const sum = result.get(id);
      sum.debit += row.debit || 0;
      sum.credit += row.credit || 0;
      sum.lines++;
      sum.count++;
    });
    return Promise.resolve([...result.values()]);
  }
  // Ledger row lookup: the same filtered postings supply the visible running balance.
  return Promise.resolve(
    rows.map((row) => {
      const journal = journals.find((j) => j.transactionDetail.includes(row._id));
      return { ...row, journalId: journal._id, transactionNumber: journal.transactionNumber };
    })
  );
};
// Raw driver cursor: the general ledger reads its period rows, then their journals, without a $lookup.
const cursor = (rows) => ({
  sort() {
    return this;
  },
  toArray: async () => rows,
});
const byDate = (a, b) => a.transactionDate - b.transactionDate || a.createdAt - b.createdAt;
beforeEach(() => {
  journals = [];
  details = [];
  [10, 85, 75].forEach((amount, i) => {
    addJournal(`old-${i}`, amount, 'VOID');
    addJournal(`reverse-${i}`, amount, 'REVERSAL');
  });
  addJournal('current', 75, 'ACTIVE', 'OPENING_BALANCE', '2026-02-01');
  JournalTransaction.find.mockImplementation((filter) => query(journals.filter((row) => matches(row, filter))));
  JournalTransaction.aggregate.mockImplementation((pipeline) => aggregate(journals, pipeline));
  JournalTransactionDetail.aggregate.mockImplementation((pipeline) => aggregate(details, pipeline));
  JournalTransactionDetail.collection.find.mockImplementation((filter) =>
    cursor(details.filter((row) => matches(row, filter)).sort(byDate))
  );
  JournalTransaction.collection.find.mockImplementation((filter) => cursor(journals.filter((row) => matches(row, filter))));
  JournalTransactionDetail.find.mockImplementation((filter) => ({
    setOptions: () => ({ distinct: async () => details.filter((row) => matches(row, filter)).map((row) => row._id) }),
  }));
  Account.find.mockReturnValue(query(accounts));
  CategoryAccount.find.mockReturnValue(query([]));
  AccountingPeriod.findOne.mockReturnValue(query(null));
  settingService.getReportNumberFormat.mockResolvedValue({ precision: 3, negativeFormat: 'minus' });
});
const range = { site: 'site', startDate: '2026-01-01', endDate: '2026-12-31' };

test('PRO-155: 415 of historical postings becomes 75 in ledger totals, rows, and trial-balance movements', async () => {
  const ledger = await getGeneralLedger(range);
  expect(ledger.periodDebitTotal).toBe(75);
  expect(ledger.periodCreditTotal).toBe(75);
  const cash = ledger.accounts.find((row) => row.account.id === 'cash');
  expect(cash.transactions).toHaveLength(1);
  expect(cash.transactions[0].journalId).toBe('current');
  expect(cash.closingBalance).toBe(75);
  const trial = await getTrialBalance(range);
  expect(trial.statement.totals.debit).toBe(75);
  expect(trial.statement.totals.credit).toBe(75);
  expect(trial.statement.journal_count).toBe(1);
  expect(trial.statement.modules).toEqual({ 'Saldo Awal': 1 });
});

test('ledger rows keep postings without a journal and repeat a posting held by two journals', async () => {
  details.push({
    _id: 'orphan-d',
    account: 'cash',
    debit: 5,
    credit: 0,
    site: 'site',
    deleted: false,
    transactionType: 'DEFAULT',
    transactionDate: date('2026-03-01'),
    createdAt: date('2026-03-01'),
  });
  const current = journals.find((row) => row._id === 'current');
  journals.push({ ...current, _id: 'copy', transactionNumber: 99, status: 'ACTIVE', sourceType: null });
  const ledger = await getGeneralLedger(range);
  const cash = ledger.accounts.find((row) => row.account.id === 'cash');
  expect(cash.transactions.map((row) => row.journalId)).toEqual(['current', 'copy', undefined]);
  expect(cash.transactions.map((row) => row.transactionNumber)).toEqual([current.transactionNumber, 99, undefined]);
});

test('moving the conversion date leaves the previous cutoff clean', async () => {
  const ledger = await getGeneralLedger({ ...range, endDate: '2026-01-31' });
  expect(ledger.periodDebitTotal).toBe(0);
  expect(ledger.accounts).toEqual([]);
  const trial = await getTrialBalance({ ...range, endDate: '2026-01-31' });
  expect(trial.statement.totals.debit).toBe(0);
  expect(trial.statement.journal_count).toBe(0);
});

test('cleared opening-only accounts disappear while ordinary void/reversal activity remains, with precision 3', async () => {
  addJournal('cleared-old', 15, 'VOID', 'OPENING_BALANCE', '2026-01-01', 'cleared');
  addJournal('cleared-reverse', 15, 'REVERSAL', 'OPENING_BALANCE', '2026-01-01', 'cleared');
  addJournal('ordinary', 2.125, 'VOID', 'DEFAULT');
  addJournal('ordinary-reverse', 2.125, 'REVERSAL', 'DEFAULT');
  const ledger = await getGeneralLedger(range);
  expect(ledger.accounts.map((row) => row.account.id)).not.toContain('cleared');
  expect(ledger.periodDebitTotal).toBe(79.25);
  expect(ledger.accounts.find((row) => row.account.id === 'cash').transactions).toHaveLength(3);
  expect(ledger.precision).toBe(3);
});

test('reset excludes all opening history and removes internal reversals from profit-loss module counts', async () => {
  journals.find((row) => row._id === 'current').status = 'VOID';
  addJournal('last-reversal', 75, 'REVERSAL', 'OPENING_BALANCE', '2026-02-01');
  const ledger = await getGeneralLedger(range);
  expect(ledger.accounts).toEqual([]);
  const trial = await getTrialBalance(range);
  expect(trial.statement.totals.debit).toBe(0);
  expect(trial.statement.journal_count).toBe(0);
  const profit = await getProfitLoss(range);
  expect(profit.statement.current.journal_count).toBe(0);
  expect(profit.statement.current.modules).toEqual({});
});

describe('PRO-82: reports after two historical close/reopen cycles', () => {
  const nominal = [
    { _id: 'revenue', accountNumber: '4-10001', name: 'Revenue', category: { categoryID: 'PDP', isDebit: false } },
    { _id: 'expense', accountNumber: '6-10001', name: 'Expense', category: { categoryID: 'BOP', isDebit: true } },
  ];
  const retained = {
    _id: 'retained',
    accountNumber: '3-10002',
    name: 'Retained earnings',
    category: { categoryID: 'EKU', isDebit: false },
  };
  const post = (id, day, lines, transactionType = 'DEFAULT', status = 'ACTIVE', lineType = transactionType) => {
    const rows = lines.map((line, i) => ({
      _id: `${id}-${i}`,
      debit: 0,
      credit: 0,
      ...line,
      site: 'site',
      deleted: false,
      transactionDate: date(day),
      ...(lineType ? { transactionType: lineType } : {}),
    }));
    details.push(...rows);
    journals.push({
      _id: id,
      site: 'site',
      deleted: false,
      transactionDate: date(day),
      transactionType,
      status,
      transactionDetail: rows.map((row) => row._id),
    });
  };
  const year = { site: 'site', startDate: '2026-01-01', endDate: '2026-11-30' };

  beforeEach(() => {
    Account.find.mockImplementation((filter) => query(filter.category ? nominal : [...accounts, retained, ...nominal]));
    post('retained-opening', '2026-01-01', [
      { account: 'cash', debit: 500 },
      { account: 'retained', credit: 500 },
    ]);
    post('october-sale', '2026-10-01', [
      { account: 'cash', debit: 1000 },
      { account: 'revenue', credit: 1000 },
    ]);
    [1, 2].forEach((cycle) => {
      post(
        `closing-${cycle}`,
        '2026-10-31',
        [
          { account: 'revenue', debit: 1000 },
          { account: 'retained', credit: 1000 },
        ],
        'CLOSING',
        'VOID'
      );
      // Old reversals had a CLOSING header but DEFAULT (or absent) types on their details.
      post(
        `reversal-${cycle}`,
        '2026-10-31',
        [
          { account: 'revenue', credit: 1000 },
          { account: 'retained', debit: 1000 },
        ],
        'CLOSING',
        'REVERSAL',
        cycle === 1 ? null : 'DEFAULT'
      );
    });
    post('november-sale', '2026-11-01', [
      { account: 'cash', debit: 2.86 },
      { account: 'revenue', credit: 2.86 },
    ]);
    post('november-expense', '2026-11-02', [
      { account: 'expense', debit: 1100.125 },
      { account: 'cash', credit: 1100.125 },
    ]);
    const ordinary = [
      { account: 'cash', debit: 10 },
      { account: 'revenue', credit: 10 },
    ];
    post('voided-sale', '2026-11-03', ordinary, 'DEFAULT', 'VOID');
    post(
      'reversed-sale',
      '2026-11-03',
      ordinary.map((line) => ({
        account: line.account,
        debit: line.credit || 0,
        credit: line.debit || 0,
      })),
      'DEFAULT',
      'REVERSAL'
    );
  });

  test('worksheet profit matches real year-to-date activity, without multiplying revenue or debiting retained earnings', async () => {
    const trial = await getTrialBalance(year);
    expect(trial.accounts.find((row) => row.account.id === 'revenue').closing).toEqual({ debit: null, credit: 1002.86 });
    expect(trial.accounts.find((row) => row.account.id === 'retained').closing).toEqual({ debit: null, credit: 500 });
    expect(trial.profit).toBe(-97.265);
    expect(trial.statement.selisih).toEqual({ open: 0, move: 0, close: 0 });
    const profit = await getProfitLoss(year);
    expect(profit.summary.profitAfterTax).toBe(trial.profit);
    expect(profit.statement.current.journal_count).toBe(5);
    expect(profit.precision).toBe(3);
  });

  test('November opening balances exclude old reversals while ordinary void/reversal movements stay intact', async () => {
    const trial = await getTrialBalance({ ...year, startDate: '2026-11-01' });
    const revenue = trial.statement.groups.flatMap((group) => group.rows).find((row) => row.id === 'revenue');
    expect(revenue).toMatchObject({ open_credit: 1000, debit: 10, credit: 12.86, close_credit: 1002.86 });
    const earnings = trial.accounts.find((row) => row.account.id === 'retained');
    expect(earnings.opening).toEqual({ debit: null, credit: 500 });
    expect(trial.precision).toBe(3);
  });

  test('profit loss comparison and net profit ignore historical closing reversals, but includeClosing keeps real transfers', async () => {
    post(
      'active-closing',
      '2026-11-30',
      [
        { account: 'revenue', debit: 1002.86 },
        { account: 'expense', credit: 1100.125 },
        { account: 'retained', debit: 97.265 },
      ],
      'CLOSING'
    );
    const profit = await getProfitLoss({
      ...year,
      startDate: '2026-11-01',
      compareStartDate: '2026-10-01',
      compareEndDate: '2026-10-31',
    });
    expect(profit.summary.profitAfterTax).toBe(-1097.265);
    expect(profit.statement.compare.totals.laba_bersih).toBe(1000);
    expect(await getNetProfit(year)).toBeCloseTo(-97.265, 6);
    expect(await getNetProfit({ ...year, includeClosing: true })).toBeCloseTo(0, 6);
  });
});
