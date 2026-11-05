const {
  summarizeAccounts,
  grandTotals,
  paginate,
  buildTransactions,
} = require('../../../src/modules/generalLedger/generalLedger.calc');

const debit = { isDebit: true };
const credit = { isDebit: false };

const accounts = [
  { _id: 'asset', category: debit },
  { _id: 'cash', category: debit },
  { _id: 'bank', category: debit },
  { _id: 'loan', category: credit },
  { _id: 'accum', category: debit, isContra: true },
  { _id: 'idle', category: debit },
];
const memberIds = new Map([
  ['asset', ['asset', 'cash', 'bank']],
  ['cash', ['cash']],
  ['bank', ['bank']],
  ['loan', ['loan']],
  ['accum', ['accum']],
  ['idle', ['idle']],
]);

const map = (obj) => new Map(Object.entries(obj));

describe('summarizeAccounts', () => {
  const openingById = map({ cash: { debit: 100, credit: 0 }, accum: { debit: 0, credit: 50 } });
  const periodById = map({
    cash: { debit: 500, credit: 100, count: 2 },
    bank: { debit: 300, credit: 300, count: 2 },
    loan: { debit: 0, credit: 1000, count: 1 },
  });
  const entries = summarizeAccounts({ accounts, memberIds, openingById, periodById });
  const byKey = Object.fromEntries(entries.map((e) => [e.key, e]));

  test('balances follow the normal balance side', () => {
    expect(byKey.cash.openingBalance).toBe(100);
    expect(byKey.cash.closingBalance).toBe(500);
    expect(byKey.loan.closingBalance).toBe(1000);
    expect(byKey.accum.openingBalance).toBe(50);
  });

  test('a head sums its own and its sub accounts', () => {
    expect(byKey.asset.isHead).toBe(true);
    expect(byKey.asset.openingBalance).toBe(100);
    expect(byKey.asset.periodDebit).toBe(800);
    expect(byKey.asset.periodCredit).toBe(400);
    expect(byKey.asset.transactionCount).toBe(4);
    expect(byKey.asset.closingBalance).toBe(500);
  });

  test('an account that nets to zero but has transactions is listed', () => {
    expect(byKey.bank.closingBalance).toBe(0);
    expect(byKey.bank.visible).toBe(true);
  });

  test('an account with a balance brought forward is listed even without transactions', () => {
    expect(byKey.accum.transactionCount).toBe(0);
    expect(byKey.accum.visible).toBe(true);
  });

  test('an account without balance and transactions is not listed', () => {
    expect(byKey.idle.visible).toBe(false);
  });

  test('float noise in the opening balance does not count as a balance', () => {
    const noisy = summarizeAccounts({
      accounts: [{ _id: 'idle', category: debit }],
      memberIds: new Map([['idle', ['idle']]]),
      openingById: map({ idle: { debit: 0.1 + 0.2, credit: 0.3 } }),
      periodById: new Map(),
    });
    expect(noisy[0].visible).toBe(false);
  });
});

describe('grandTotals', () => {
  const periodById = map({
    cash: { debit: 500, credit: 100 },
    bank: { debit: 300, credit: 300 },
    asset: { debit: 40, credit: 0 }, // a posting that still sits on the head account itself
  });

  test('counts every posting once even when a head repeats its sub accounts', () => {
    const entries = [{ members: ['asset', 'cash', 'bank'] }, { members: ['cash'] }, { members: ['bank'] }];
    expect(grandTotals(entries, periodById)).toEqual({ periodDebitTotal: 840, periodCreditTotal: 400 });
  });

  test('only the listed accounts count', () => {
    expect(grandTotals([{ members: ['cash'] }], periodById)).toEqual({ periodDebitTotal: 500, periodCreditTotal: 100 });
  });
});

describe('paginate', () => {
  const list = [1, 2, 3, 4, 5];

  test('slices a page and reports the totals', () => {
    expect(paginate(list, 2, 2)).toEqual({
      items: [3, 4],
      pagination: { page: 2, limit: 2, totalAccounts: 5, totalPages: 3 },
    });
  });

  test('the last page may be shorter, a page past the end is empty', () => {
    expect(paginate(list, 3, 2).items).toEqual([5]);
    expect(paginate(list, 9, 2).items).toEqual([]);
  });

  test('without a limit everything is on one page', () => {
    expect(paginate(list)).toEqual({
      items: list,
      pagination: { page: 1, limit: 5, totalAccounts: 5, totalPages: 1 },
    });
  });

  test('an empty list has one page', () => {
    expect(paginate([], 1, 20).pagination.totalPages).toBe(1);
  });
});

describe('buildTransactions', () => {
  const [asset, cash] = summarizeAccounts({
    accounts: accounts.slice(0, 2),
    memberIds,
    openingById: map({ cash: { debit: 100, credit: 0 } }),
    periodById: new Map(),
  });
  const rows = [
    { account: 'bank', transactionDate: '2026-01-02', createdAt: '2026-01-02T08:00:00Z', debit: 0, credit: 30 },
    { account: 'cash', transactionDate: '2026-01-01', createdAt: '2026-01-01T09:00:00Z', debit: 50, credit: 0 },
    { account: 'cash', transactionDate: '2026-01-02', createdAt: '2026-01-02T07:00:00Z', debit: 0, credit: 20 },
  ];
  const infoById = new Map([
    ['cash', { accountNumber: '1-1', name: 'Kas' }],
    ['bank', { accountNumber: '1-2', name: 'Bank' }],
  ]);

  test('runs the balance from the opening balance in date order', () => {
    const result = buildTransactions(
      cash,
      rows.filter((r) => r.account === 'cash'),
      infoById
    );
    expect(result.map((t) => t.balance)).toEqual([150, 130]);
    expect(result[0].account).toBeUndefined();
  });

  test('a head merges its sub accounts and names the sub account of each row', () => {
    const result = buildTransactions(asset, rows, infoById);
    expect(result.map((t) => t.balance)).toEqual([150, 130, 100]);
    expect(result.map((t) => t.account.name)).toEqual(['Kas', 'Kas', 'Bank']);
  });
});
