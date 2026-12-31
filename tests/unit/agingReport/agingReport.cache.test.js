const mockCollections = {};
const mockModel = (name) => {
  mockCollections[name] = { rows: [] };
  const matches = (row, filter) =>
    Object.entries(filter).every(([key, rule]) => {
      if (key === 'site') return true;
      if (rule.$gte) return row[key] >= rule.$gte;
      if (rule.$lte) return row[key] <= rule.$lte;
      return row[key] !== rule.$ne;
    });
  const select = (filter) => mockCollections[name].rows.filter((row) => matches(row, filter));
  return {
    collection: {
      countDocuments: async (filter) => select(filter).length,
      find: (filter, { projection }) => ({
        toArray: async () =>
          select(filter).map((row) =>
            Object.fromEntries(Object.entries(row).filter(([key]) => key === '_id' || projection[key]))
          ),
      }),
      aggregate: ([{ $match }]) => ({
        toArray: async () => {
          const rows = select($match);
          return rows.length ? [{ count: rows.length, times: rows.reduce((sum, row) => sum + +row.updatedAt, 0) }] : [];
        },
      }),
    },
  };
};
jest.mock('mongoose', () => ({ Types: { ObjectId: function ObjectId() {} } }));
jest.mock('../../../src/modules/sale/sale.model', () => ({ Sale: mockModel('sale') }));
jest.mock('../../../src/modules/salePayment/salePayment.model', () => ({ SalePayment: mockModel('payment') }));
jest.mock('../../../src/modules/saleReturn/saleReturn.model', () => ({ SaleReturn: mockModel('return') }));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.model', () => ({ PurchaseBill: mockModel('bill') }));
jest.mock('../../../src/modules/purchasePayment/purchasePayment.model', () => ({ PurchasePayment: mockModel('pv') }));
jest.mock('../../../src/modules/purchaseReturn/purchaseReturn.model', () => ({ PurchaseReturn: mockModel('pr') }));
jest.mock('../../../src/modules/expense/expense.model', () => ({ Expense: mockModel('expense') }));
jest.mock('../../../src/modules/expense/expensePayment.model', () => ({ ExpensePayment: mockModel('ep') }));
jest.mock('../../../src/modules/account/account.model', () => ({ Account: mockModel('account') }));
jest.mock('../../../src/modules/contact/contact.model', () => ({ Contact: mockModel('contact') }));
jest.mock('../../../src/modules/tag/tag.model', () => ({ Tag: mockModel('tag') }));
jest.mock('../../../src/modules/setting/setting.model', () => ({
  AccountMapping: mockModel('mapping'),
  GeneralSetting: mockModel('setting'),
}));
jest.mock('../../../src/modules/journal/journal.model', () => ({ JournalTransaction: mockModel('journal') }));
jest.mock('../../../src/modules/journal/journalDetail.model', () => ({ JournalTransactionDetail: mockModel('detail') }));

const cache = require('../../../src/modules/agingReport/agingReport.cache');
const { signatureOf } = require('../../../src/modules/agingReport/agingReport.signature');

const OLD = new Date('2026-10-01');
const END = new Date('2026-11-30T16:59:59.999Z');
const TODAY = new Date('2026-12-31');
const sale = {
  _id: 's',
  status: 'SENT',
  transactionDate: OLD,
  dueDate: OLD,
  finalAmount: 100,
  paidAmount: 0,
  updatedAt: OLD,
};
const add = (name, row) => mockCollections[name].rows.push({ updatedAt: new Date(), ...row });
const load = jest.fn();
const read = (end) => cache.reuse('key', 'site', 'receivable', load, end);

beforeEach(() => {
  cache.clear();
  Object.values(mockCollections).forEach((collection) => Object.assign(collection, { rows: [] }));
  mockCollections.sale.rows = [{ ...sale }];
  mockCollections.account.rows = [{ _id: 'ar', name: 'Piutang', balance: 100, updatedAt: OLD }];
  mockCollections.detail.rows = [{ _id: 'd', transactionDate: OLD, updatedAt: OLD }];
  load.mockReset();
  load.mockImplementation(async () => ({
    signatures: new Map(mockCollections.sale.rows.map((row) => [row._id, signatureOf(row)])),
  }));
});

test('requests that arrive together share one calculation, and so do later ones', async () => {
  const [first, second] = await Promise.all([read(END), read(END)]);
  expect(second).toBe(first);
  expect(await read(END)).toBe(first);
  expect(load).toHaveBeenCalledTimes(1);
});

test('a payment made today keeps a past position but not that of today', async () => {
  const payToday = () => {
    Object.assign(mockCollections.sale.rows[0], { paidAmount: 40, status: 'PARTIALLY_PAID', updatedAt: new Date() });
    Object.assign(mockCollections.account.rows[0], { balance: 60, updatedAt: new Date() });
    add('payment', { paymentDate: TODAY });
    add('journal', { transactionDate: TODAY });
    add('detail', { transactionDate: TODAY });
  };
  await read(END);
  payToday();
  await read(END);
  expect(load).toHaveBeenCalledTimes(1);

  cache.clear();
  load.mockClear();
  await read();
  payToday();
  await read();
  expect(load).toHaveBeenCalledTimes(2);
});

test.each([
  ['a payment dated before the report date', () => add('payment', { paymentDate: OLD })],
  ['a journal line dated before it', () => add('detail', { transactionDate: OLD })],
  ['a removed journal line', () => mockCollections.detail.rows.pop()],
  ['a deleted journal line', () => Object.assign(mockCollections.detail.rows[0], { deleted: true })],
  ['a journal that got a reversal', () => add('journal', { transactionDate: OLD })],
  ['a new due date', () => Object.assign(mockCollections.sale.rows[0], { dueDate: TODAY, updatedAt: new Date() })],
  ['a voided invoice', () => Object.assign(mockCollections.sale.rows[0], { status: 'VOID', updatedAt: new Date() })],
  ['an invoice added on an old date', () => add('sale', { ...sale, _id: 'new' })],
  ['a renamed account', () => Object.assign(mockCollections.account.rows[0], { name: 'Piutang Usaha' })],
  ['a renamed customer', () => add('contact', {})],
])('%s makes the past position calculate again', async (_, change) => {
  await read(END);
  change();
  await read(END);
  expect(load).toHaveBeenCalledTimes(2);
});

test('a write during the calculation is seen by the next request', async () => {
  load.mockImplementationOnce(async () => {
    add('payment', { paymentDate: OLD });
    return { signatures: new Map([['s', signatureOf(sale)]]) };
  });
  await read(END);
  await read(END);
  expect(load).toHaveBeenCalledTimes(2);
});

test('a failed calculation is not kept', async () => {
  load.mockRejectedValueOnce(new Error('db'));
  await expect(read(END)).rejects.toThrow('db');
  await expect(read(END)).resolves.toBeDefined();
});
