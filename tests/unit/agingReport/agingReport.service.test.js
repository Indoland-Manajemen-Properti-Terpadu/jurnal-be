jest.mock('mongoose', () => ({
  Types: {
    ObjectId: function ObjectId(value) {
      return { toString: () => value };
    },
  },
}));
jest.mock('../../../src/modules/sale/sale.model', () => ({ Sale: { collection: { find: jest.fn() } } }));
jest.mock('../../../src/modules/salePayment/salePayment.model', () => ({
  SalePayment: { collection: { find: jest.fn() } },
}));
jest.mock('../../../src/modules/saleReturn/saleReturn.model', () => ({ SaleReturn: { collection: { find: jest.fn() } } }));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.model', () => ({
  PurchaseBill: { collection: { find: jest.fn() } },
}));
jest.mock('../../../src/modules/purchasePayment/purchasePayment.model', () => ({
  PurchasePayment: { collection: { find: jest.fn() } },
}));
jest.mock('../../../src/modules/purchaseReturn/purchaseReturn.model', () => ({
  PurchaseReturn: { collection: { find: jest.fn() } },
}));
jest.mock('../../../src/modules/expense/expense.model', () => ({ Expense: { collection: { find: jest.fn() } } }));
jest.mock('../../../src/modules/expense/expensePayment.model', () => ({
  ExpensePayment: { collection: { find: jest.fn() } },
}));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: { collection: { find: jest.fn() } } }));
jest.mock('../../../src/modules/categoryAccount/categoryAccount.model', () => ({
  CategoryAccount: { collection: { find: jest.fn() } },
}));
jest.mock('../../../src/modules/contact/contact.model', () => ({ Contact: { collection: { find: jest.fn() } } }));
jest.mock('../../../src/modules/setting/setting.model', () => ({ AccountMapping: { collection: { find: jest.fn() } } }));
jest.mock('../../../src/modules/journal/journal.model', () => ({
  JournalTransaction: { collection: { find: jest.fn(), aggregate: jest.fn() }, find: jest.fn() },
}));
jest.mock('../../../src/modules/journal/journalDetail.model', () => ({
  JournalTransactionDetail: { collection: { find: jest.fn() } },
}));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: jest.fn() }));
jest.mock('../../../src/config/logger', () => ({ warn: jest.fn() }));

const { Sale } = require('../../../src/modules/sale/sale.model');
const { SalePayment } = require('../../../src/modules/salePayment/salePayment.model');
const { SaleReturn } = require('../../../src/modules/saleReturn/saleReturn.model');
const { PurchaseBill } = require('../../../src/modules/purchaseBill/purchaseBill.model');
const { PurchasePayment } = require('../../../src/modules/purchasePayment/purchasePayment.model');
const { PurchaseReturn } = require('../../../src/modules/purchaseReturn/purchaseReturn.model');
const { Expense } = require('../../../src/modules/expense/expense.model');
const { ExpensePayment } = require('../../../src/modules/expense/expensePayment.model');
const { Account } = require('../../../src/modules/account/account.model');
const { CategoryAccount } = require('../../../src/modules/categoryAccount/categoryAccount.model');
const { Contact } = require('../../../src/modules/contact/contact.model');
const { AccountMapping } = require('../../../src/modules/setting/setting.model');
const { JournalTransaction } = require('../../../src/modules/journal/journal.model');
const { JournalTransactionDetail } = require('../../../src/modules/journal/journalDetail.model');
const settings = require('../../../src/modules/setting/setting.service');
const { getReport, getSnapshot, selectAccounts } = require('../../../src/modules/agingReport/agingReport.service');

const models = [
  Sale,
  SalePayment,
  SaleReturn,
  PurchaseBill,
  PurchasePayment,
  PurchaseReturn,
  Expense,
  ExpensePayment,
  Account,
  CategoryAccount,
  Contact,
  AccountMapping,
  JournalTransaction,
  JournalTransactionDetail,
];
const rows = (model, data) =>
  model.collection.find.mockReturnValue({ limit: jest.fn().mockReturnThis(), toArray: jest.fn().mockResolvedValue(data) });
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
  JournalTransaction.collection.aggregate.mockReturnValue({ toArray: jest.fn().mockResolvedValue([]) });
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
  rows(Contact, [{ _id: 'c', displayName: 'PT Contoh', contactType: ['Unit'] }]);
  rows(Sale, [invoice]);
  rows(JournalTransaction, [
    { _id: 'j', transactionDate: '2026-01-01', sourceType: 'SALE', sourceId: 'i', transactionDetail: ['d'] },
    { _id: 'manual', transactionDate: '2026-01-02', transactionNumber: 2, transactionDetail: ['m'] },
  ]);
  rows(JournalTransactionDetail, [
    { _id: 'd', account: 'ar', debit: 100, transactionDate: '2026-01-01' },
    { _id: 'm', account: 'ar', debit: 10, transactionDate: '2026-01-02' },
  ]);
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
test('loads reversals that are not in the initial journal set', async () => {
  rows(JournalTransaction, [
    {
      _id: 'j',
      transactionDate: '2026-01-01',
      sourceType: 'SALE',
      sourceId: 'i',
      transactionDetail: ['d'],
      reversedBy: 'r',
    },
  ]);
  JournalTransaction.collection.find
    .mockImplementationOnce(() => ({
      limit: jest.fn().mockReturnThis(),
      toArray: jest.fn().mockResolvedValue([
        {
          _id: 'j',
          transactionDate: '2026-01-01',
          sourceType: 'SALE',
          sourceId: 'i',
          transactionDetail: ['d'],
          reversedBy: 'r',
        },
      ]),
    }))
    .mockImplementationOnce(() => ({
      limit: jest.fn().mockReturnThis(),
      toArray: jest.fn().mockResolvedValue([{ _id: 'r', transactionDate: '2026-01-03', transactionDetail: [] }]),
    }));

  await getReport('site-a', 'receivable', { asOf: '2026-09-30' });

  expect(JournalTransaction.collection.find).toHaveBeenCalledTimes(2);
  expect(JournalTransaction.collection.find.mock.calls[1][0]._id.$in.map(String)).toEqual(['r']);
});
test('applies caller projections only to aging document, payment and return reads', async () => {
  const projections = {
    documents: { transactionNumber: 1 },
    payments: { paymentDate: 1 },
    returns: { transactionDate: 1 },
  };

  await getReport('site-a', 'receivable', { asOf: '2026-09-30', projections });

  expect(Sale.collection.find.mock.calls[0][1]).toEqual({ projection: projections.documents });
  expect(SalePayment.collection.find.mock.calls[0][1]).toEqual({ projection: projections.payments });
  expect(SaleReturn.collection.find.mock.calls[0][1]).toEqual({ projection: projections.returns });
});
test('AP default mapping 2-20200 is included and retention/unbilled balances stay outside aging', async () => {
  rows(Sale, []);
  rows(PurchaseBill, [invoice]);
  rows(Account, [
    { _id: 'ar', accountNumber: '2-20200', name: 'AP', category: 'cat' },
    { _id: 'ret', accountNumber: '2-10160', name: 'Retensi', category: 'cat' },
    { _id: 'unbilled', accountNumber: '2-10150', name: 'BD', category: 'cat' },
  ]);
  rows(CategoryAccount, [{ _id: 'cat', isDebit: false, categoryID: 'AP' }]);
  rows(AccountMapping, [{ key: 'accounts_payable', account: 'ar' }]);
  rows(JournalTransaction, [{ _id: 'j', transactionDate: '2026-01-01', transactionDetail: ['d'] }]);
  rows(JournalTransactionDetail, [
    { _id: 'd', account: 'ar', credit: 100, transactionDate: '2026-01-01' },
    { _id: 'r', account: 'ret', credit: 30 },
    { _id: 'u', account: 'unbilled', credit: 20 },
  ]);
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
  expect(Sale.collection.find).not.toHaveBeenCalled();
});
test('no data produces zero percentages rather than NaN, with precision supplied by caller', async () => {
  rows(Sale, []);
  rows(JournalTransactionDetail, []);
  rows(JournalTransaction, []);
  const report = await getReport('site-a', 'receivable', { asOf: '2026-09-30', precision: 0 });
  expect(report.totals.total).toBe(0);
  expect(report.percentages.total).toBe(0);
  expect(report.reconciliation.status).toBe('MATCHED');
  expect(settings.getDecimalPrecision).not.toHaveBeenCalled();
});

test('invoice-only snapshot preserves invoice positions while excluding the ledger-owner scan', async () => {
  const full = await getSnapshot('site-a', 'receivable', { asOf: '2026-09-30' });
  JournalTransaction.collection.find.mockClear();
  JournalTransactionDetail.collection.find.mockClear();
  const linked = await getSnapshot('site-a', 'receivable', { asOf: '2026-09-30', invoiceJournalsOnly: true });
  expect(linked.rawInvoices).toEqual(full.rawInvoices);
  const journalFilter = JournalTransaction.collection.find.mock.calls[0][0];
  expect(journalFilter.$or.some((clause) => clause.transactionDetail)).toBe(false);
  expect(JournalTransactionDetail.collection.find).toHaveBeenCalledTimes(1);
  expect(JournalTransactionDetail.collection.find.mock.calls[0][0].$and[0]).toEqual({ _id: { $in: ['d', 'm'] } });
});
