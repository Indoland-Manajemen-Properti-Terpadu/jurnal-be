jest.mock('mongoose', () => ({
  Types: {
    ObjectId: function ObjectId(value) {
      return { toString: () => value };
    },
  },
}));
jest.mock('../../../src/modules/sale/sale.model', () => ({ Sale: { collection: { find: jest.fn() } } }));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { collection: { find: jest.fn() } } }));
jest.mock('../../../src/modules/categoryAccount/categoryAccount.model', () => ({
  CategoryAccount: { collection: { find: jest.fn() } },
}));
jest.mock('../../../src/modules/contact/contact.model', () => ({ Contact: { collection: { find: jest.fn() } } }));
jest.mock('../../../src/modules/setting/setting.model', () => ({ AccountMapping: { collection: { find: jest.fn() } } }));
jest.mock('../../../src/modules/journal/journal.model', () => ({
  JournalTransaction: { collection: { find: jest.fn() }, find: jest.fn() },
}));
jest.mock('../../../src/modules/journal/journalDetail.model', () => ({
  JournalTransactionDetail: { collection: { find: jest.fn() } },
}));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: jest.fn() }));
jest.mock('../../../src/modules/agingReport/agingReport.source', () => ({ readSource: jest.fn() }));
jest.mock('../../../src/config/logger', () => ({ warn: jest.fn() }));

const { Sale } = require('../../../src/modules/sale/sale.model');
const { Account } = require('../../../src/modules/account/account.model');
const { CategoryAccount } = require('../../../src/modules/categoryAccount/categoryAccount.model');
const { AccountMapping } = require('../../../src/modules/setting/setting.model');
const { JournalTransaction } = require('../../../src/modules/journal/journal.model');
const settings = require('../../../src/modules/setting/setting.service');
const { readSource } = require('../../../src/modules/agingReport/agingReport.source');
const { getReport, selectAccounts } = require('../../../src/modules/agingReport/agingReport.service');

const models = [Sale, Account, CategoryAccount, AccountMapping, JournalTransaction];
const rows = (model, data) =>
  model.collection.find.mockReturnValue({ limit: jest.fn().mockReturnThis(), toArray: jest.fn().mockResolvedValue(data) });
/** The rows agingReport.source hands out; postings name their journal as the source does. */
let source;
const given = (rowsByName) => Object.assign(source, rowsByName);
const invoice = {
  _id: 'i',
  transactionNumber: 'INV/01',
  customer: 'c',
  vendor: 'c',
  status: 'PAID',
  transactionDate: '2026-01-01',
  dueDate: '2026-02-01',
  items: [{ journalTransaction: 'j', accountReceivable: 'ar' }],
  journalTransaction: 'j',
  payableAccount: 'ar',
  finalAmount: 100,
  remainingAmount: 0,
};
beforeEach(() => {
  jest.clearAllMocks();
  models.forEach((model) => rows(model, []));
  settings.getDecimalPrecision.mockResolvedValue(4);
  JournalTransaction.find.mockReturnValue({
    setOptions: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    session: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue([]),
  });
  rows(Account, [{ _id: 'ar', accountNumber: '1-10108', name: 'Piutang', category: 'cat' }]);
  rows(CategoryAccount, [{ _id: 'cat', isDebit: true, categoryID: 'AR' }]);
  source = {
    documents: [invoice],
    payments: [],
    returns: [],
    contacts: [{ _id: 'c', displayName: 'PT Contoh', contactType: ['Unit'] }],
    journals: [
      { _id: 'j', transactionDate: '2026-01-01', sourceType: 'SALE', sourceId: 'i' },
      { _id: 'manual', transactionDate: '2026-01-02', transactionNumber: 2 },
    ],
    postings: [
      { _id: 'd', account: 'ar', debit: 100, transactionDate: '2026-01-01', journalId: 'j' },
      { _id: 'm', account: 'ar', debit: 10, transactionDate: '2026-01-02', journalId: 'manual' },
    ],
  };
  readSource.mockImplementation(async (site, kind, selectIds) => {
    source.accountIds = [...selectIds(source)];
    return source;
  });
});
test('reconciliation remains full site under search, with a manual journal link and one precision read', async () => {
  const report = await getReport('site-a', 'receivable', { asOf: '2026-09-30', search: 'not-found' });
  expect(report.rows).toEqual([]);
  expect(report.reconciliation).toMatchObject({
    scope: 'site',
    invoiceBalance: 100,
    ledgerBalance: 110,
    difference: -10,
    status: 'DIFFERENCE',
  });
  expect(report.reconciliation.journals[0]).toMatchObject({
    journalId: 'manual',
    amount: 10,
    differenceAmount: -10,
    accounts: [expect.objectContaining({ accountNumber: '1-10108', debit: 10, credit: 0 })],
    url: '/v1/journal/detail/manual',
  });
  expect(settings.getDecimalPrecision).toHaveBeenCalledTimes(1);
  models
    .filter((model) => model !== CategoryAccount)
    .forEach((model) => model.collection.find.mock.calls.forEach(([filter]) => expect(String(filter.site)).toBe('site-a')));
  expect(report.reconciliation.accounts[0]).toMatchObject({ isHead: false, isPostable: true, normalBalance: 'debit' });
});
test('only postings up to the report date of the asked accounts count, without superseded opening balances', async () => {
  JournalTransaction.find.mockReturnValue({
    setOptions: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    session: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue([{ _id: 'old', transactionDetail: ['m'] }]),
  });
  source.postings.push(
    { _id: 'later', account: 'ar', debit: 500, transactionDate: '2026-10-01', journalId: 'manual' },
    { _id: 'other', account: 'bank', debit: 700, transactionDate: '2026-01-02', journalId: 'manual' }
  );
  const report = await getReport('site-a', 'receivable', { asOf: '2026-09-30' });
  expect(report.reconciliation).toMatchObject({ ledgerBalance: 100, status: 'MATCHED' });
  expect(source.accountIds).toEqual(['ar']);
});
test('AP default mapping 2-20200 is included and retention/unbilled balances stay outside aging', async () => {
  rows(Account, [
    { _id: 'ar', accountNumber: '2-20200', name: 'AP', category: 'cat' },
    { _id: 'ret', accountNumber: '2-10160', name: 'Retensi', category: 'cat' },
    { _id: 'unbilled', accountNumber: '2-10150', name: 'BD', category: 'cat' },
  ]);
  rows(CategoryAccount, [{ _id: 'cat', isDebit: false, categoryID: 'AP' }]);
  rows(AccountMapping, [{ key: 'accounts_payable', account: 'ar' }]);
  given({
    journals: [{ _id: 'j', transactionDate: '2026-01-01' }],
    postings: [
      { _id: 'd', account: 'ar', credit: 100, transactionDate: '2026-01-01', journalId: 'j' },
      { _id: 'r', account: 'ret', credit: 30, transactionDate: '2026-01-01' },
      { _id: 'u', account: 'unbilled', credit: 20, transactionDate: '2026-01-01' },
    ],
  });
  const report = await getReport('site-a', 'payable', { asOf: '2026-09-30' });
  expect(report.summary.total).toBe(100);
  expect(report.reconciliation.status).toBe('MATCHED');
  expect(report.outsideAging.map((row) => row.amount)).toEqual([30, 20]);
  expect(report.reconciliation.accounts.map((row) => row.accountNumber)).toEqual(['2-20200']);
});
test('account selection excludes bank, expense, employee advances, accruals, retention and heads despite references', () => {
  const category = { categoryID: 'AP', isDebit: false };
  const accounts = [
    { _id: 'head', accountNumber: '2-20100', category, subAccount: ['mid'] },
    { _id: 'mid', accountNumber: 'custom', category, headAccount: 'head', subAccount: ['leaf'] },
    { _id: 'leaf', accountNumber: 'custom-leaf', category, headAccount: 'mid' },
    { _id: 'mapped', accountNumber: '2-20200', category },
    { _id: 'ret', accountNumber: '2-10151', category },
    { _id: 'accrual', accountNumber: '2-10001', category },
    { _id: 'bank', accountNumber: '1-10600', category: { categoryID: 'KB' } },
    { _id: 'expense', accountNumber: '6-60007', category: { categoryID: 'BOP' } },
  ];
  const { selected, informational } = selectAccounts(
    'payable',
    accounts,
    [
      { key: 'accounts_payable', account: 'mapped' },
      { key: 'purchase_retention_payable', account: 'ret' },
    ],
    [{ payableAccount: 'ret' }, { payableAccount: 'accrual' }, { payableAccount: 'expense' }],
    [{ mappingAccount: { apAccount: 'bank' } }]
  );
  expect([...selected].sort()).toEqual(['leaf', 'mapped']);
  expect(informational[0].code).toBe('2-10151');
  const arAccounts = [
    { _id: 'trade', accountNumber: '1-10108', category: { categoryID: 'AR' } },
    { _id: 'staff', accountNumber: '1-10110', category: { categoryID: 'AR' } },
    { _id: 'bank', accountNumber: '1-10005', category: { categoryID: 'KB' } },
  ];
  expect([
    ...selectAccounts(
      'receivable',
      arAccounts,
      [],
      [{ items: [{ accountReceivable: 'staff' }] }],
      [{ mappingAccount: { arAccount: 'bank' } }]
    ).selected,
  ]).toEqual(['trade']);
});
test('invalid date rejected before any database call', async () => {
  await expect(getReport('site-a', 'receivable', { asOf: '2026-99-99' })).rejects.toThrow('valid');
  expect(readSource).not.toHaveBeenCalled();
});
test('no data produces zero percentages rather than NaN, with precision supplied by caller', async () => {
  given({ documents: [], postings: [], journals: [] });
  const report = await getReport('site-a', 'receivable', { asOf: '2026-09-30', precision: 0 });
  expect(report.totals.total).toBe(0);
  expect(report.percentages.total).toBe(0);
  expect(report.reconciliation.status).toBe('MATCHED');
  expect(settings.getDecimalPrecision).not.toHaveBeenCalled();
});
