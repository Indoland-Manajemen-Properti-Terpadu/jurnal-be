const mockCollections = {};
const mockMatches = (row, filter) =>
  Object.entries(filter).every(([key, rule]) => {
    if (key === 'site') return true;
    const values = [].concat(row[key]);
    if (rule && rule.$in) return values.some((value) => rule.$in.map(String).includes(String(value)));
    if (rule && rule.$gte) return row[key] >= rule.$gte;
    if (rule && '$ne' in rule) return row[key] !== rule.$ne;
    return row[key] === rule;
  });
const mockModel = (name) => {
  mockCollections[name] = { rows: [], reads: [] };
  const select = (filter) => mockCollections[name].rows.filter((row) => mockMatches(row, filter));
  return {
    collection: {
      countDocuments: async (filter) => select(filter).length,
      find: (filter) => ({
        // only ids are read without a limit
        toArray: async () => select(filter).map(({ _id }) => ({ _id })),
        limit: () => ({
          toArray: async () => {
            mockCollections[name].reads.push(filter);
            const found = select(filter).map((row) => ({ ...row }));
            if (mockCollections[name].afterRead) mockCollections[name].afterRead();
            return found;
          },
        }),
      }),
      aggregate: ([{ $match }]) => ({
        toArray: async () => {
          const rows = select($match);
          const sum = (field) => rows.reduce((total, row) => total + (row[field] || 0), 0);
          return rows.length ? [{ count: rows.length, debit: sum('debit'), credit: sum('credit') }] : [];
        },
      }),
    },
  };
};
const mockSaved = { copy: null };
jest.mock('mongoose', () => ({
  Types: {
    ObjectId: function ObjectId(value) {
      return { toString: () => String(value) };
    },
  },
}));
jest.mock('../../../src/modules/sale/sale.model', () => ({ Sale: mockModel('sale') }));
jest.mock('../../../src/modules/salePayment/salePayment.model', () => ({ SalePayment: mockModel('payment') }));
jest.mock('../../../src/modules/saleReturn/saleReturn.model', () => ({ SaleReturn: mockModel('return') }));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.model', () => ({ PurchaseBill: mockModel('bill') }));
jest.mock('../../../src/modules/purchasePayment/purchasePayment.model', () => ({ PurchasePayment: mockModel('pv') }));
jest.mock('../../../src/modules/purchaseReturn/purchaseReturn.model', () => ({ PurchaseReturn: mockModel('pr') }));
jest.mock('../../../src/modules/expense/expense.model', () => ({ Expense: mockModel('expense') }));
jest.mock('../../../src/modules/expense/expensePayment.model', () => ({ ExpensePayment: mockModel('ep') }));
jest.mock('../../../src/modules/contact/contact.model', () => ({ Contact: mockModel('contact') }));
jest.mock('../../../src/modules/journal/journal.model', () => ({ JournalTransaction: mockModel('journal') }));
jest.mock('../../../src/modules/journal/journalDetail.model', () => ({ JournalTransactionDetail: mockModel('detail') }));
jest.mock('../../../src/modules/agingReport/agingReport.source.model', () => ({
  AgingSource: {
    findOne: ({ shape }) => ({
      lean: async () => (mockSaved.copy && mockSaved.copy.shape === shape ? mockSaved.copy : null),
    }),
    updateOne: async (filter, change) => {
      mockSaved.copy = change;
    },
  },
}));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn(), warn: jest.fn() }));

const { readSource, clear } = require('../../../src/modules/agingReport/agingReport.source');

const OLD = new Date('2026-01-01');
const old = { createdAt: OLD, updatedAt: OLD };
const add = (name, row) => mockCollections[name].rows.push({ createdAt: new Date(), updatedAt: new Date(), ...row });
const change = (name, id, set) =>
  Object.assign(
    mockCollections[name].rows.find((row) => row._id === id),
    set,
    { updatedAt: new Date() }
  );
const read = (kind = 'receivable') => readSource('site', kind, () => ['ar']);
const ids = (rows) => rows.map((row) => row._id).sort();
/** Reads of a whole collection, as opposed to what changed or what a row points to. */
const fullReads = (name) => mockCollections[name].reads.filter((filter) => Object.keys(filter).join() === 'site').length;
/** Saving waits a few seconds and then compresses in the background. */
const saved = async () => {
  jest.advanceTimersByTime(5000);
  jest.useRealTimers();
  for (let i = 0; i < 100 && !mockSaved.copy; i += 1) await new Promise((resolve) => setTimeout(resolve, 10)); // eslint-disable-line no-await-in-loop
};

beforeEach(() => {
  clear();
  mockSaved.copy = null;
  Object.values(mockCollections).forEach((collection) =>
    Object.assign(collection, { rows: [], reads: [], afterRead: null })
  );
  mockCollections.sale.rows = [
    { _id: 's1', status: 'SENT', items: [{ journalTransaction: 'j1' }], ...old },
    { _id: 'draft', status: 'DRAFT', ...old },
  ];
  mockCollections.contact.rows = [{ _id: 'c', displayName: 'PT', ...old }];
  mockCollections.journal.rows = [
    { _id: 'j1', transactionDetail: ['d1'], reversedBy: 'r1', ...old },
    { _id: 'r1', transactionDetail: [], reverses: 'j1', ...old },
    { _id: 'manual', transactionDetail: ['d2'], ...old },
    { _id: 'unrelated', transactionDetail: ['x'], ...old },
  ];
  mockCollections.detail.rows = [
    { _id: 'd1', account: 'ar', debit: 100, ...old },
    { _id: 'd2', account: 'ar', debit: 10, ...old },
    { _id: 'gone', account: 'ar', debit: 5, deleted: true, ...old },
    { _id: 'x', account: 'bank', debit: 7, ...old },
  ];
});

test('reads documents, their journals, reversals and the owners of other postings', async () => {
  const source = await read();
  expect(ids(source.documents)).toEqual(['s1']);
  expect(ids(source.journals)).toEqual(['j1', 'manual', 'r1']);
  expect(source.postings.map(({ _id, journalId }) => [_id, journalId])).toEqual([
    ['d1', 'j1'],
    ['d2', 'manual'],
  ]);
});

test('later requests read only what was written since', async () => {
  await Promise.all([read(), read()]);
  add('journal', { _id: 'j2', transactionDetail: ['d3'] });
  add('detail', { _id: 'd3', account: 'ar', credit: 40 });
  add('payment', { _id: 'p1', sale: 's1', journalTransaction: 'j2' });
  change('sale', 's1', { status: 'PARTIALLY_PAID' });
  const source = await read();
  expect(source.documents[0].status).toBe('PARTIALLY_PAID');
  expect(ids(source.payments)).toEqual(['p1']);
  expect(source.postings.find((row) => row._id === 'd3').journalId).toBe('j2');
  ['sale', 'payment', 'contact'].forEach((name) => expect(fullReads(name)).toBe(1));
});

test('a row that no longer belongs leaves, and comes back when it belongs again', async () => {
  await read();
  change('sale', 's1', { status: 'DRAFT' });
  change('sale', 'draft', { status: 'SENT' });
  change('detail', 'd2', { deleted: true });
  let source = await read();
  expect([ids(source.documents), ids(source.postings)]).toEqual([['draft'], ['d1']]);
  change('sale', 's1', { status: 'SENT' });
  change('detail', 'd1', { account: 'bank' });
  source = await read();
  expect([ids(source.documents), ids(source.postings)]).toEqual([['draft', 's1'], []]);
});

test('a removed old row leaves without reading everything again', async () => {
  await read();
  mockCollections.detail.rows.splice(1, 1);
  mockCollections.journal.rows.splice(2, 1);
  const source = await read();
  expect([ids(source.postings), ids(source.journals)]).toEqual([['d1'], ['j1', 'r1']]);
  expect(fullReads('sale')).toBe(1);
});

test('a removed new row leaves without reading everything again', async () => {
  await read();
  add('detail', { _id: 'new', account: 'ar', debit: 1 });
  const before = await read();
  mockCollections.detail.rows.pop();
  const after = await read();
  expect([ids(before.postings), ids(after.postings)]).toEqual([
    ['d1', 'd2', 'new'],
    ['d1', 'd2'],
  ]);
  expect(fullReads('sale')).toBe(1);
});

test('a write while the rows are read and counted is found, without reading everything again', async () => {
  await read();
  mockCollections.detail.afterRead = () => {
    mockCollections.detail.afterRead = null;
    add('detail', { _id: 'late', account: 'ar', debit: 1 });
  };
  await read();
  expect(ids((await read()).postings)).toEqual(['d1', 'd2', 'late']);
  expect(ids((await read()).postings)).toEqual(['d1', 'd2', 'late']);
  expect(fullReads('sale')).toBe(1);
});

test('rows put back with their old dates are found', async () => {
  await read();
  mockCollections.sale.rows.push({ _id: 's2', status: 'SENT', ...old });
  expect(ids((await read()).documents)).toEqual(['s1', 's2']);
});

test('a restart continues from the saved copy and picks up what changed meanwhile', async () => {
  jest.useFakeTimers();
  await read();
  await saved();
  clear();
  mockCollections.sale.reads = [];
  add('payment', { _id: 'p1', sale: 's1' });
  const source = await read();
  expect(ids(source.payments)).toEqual(['p1']);
  expect(source.postings.map((row) => row.journalId)).toEqual(['j1', 'manual']);
  expect(fullReads('sale')).toBe(0);
});

test.each([
  ['cannot be read', () => Object.assign(mockSaved.copy, { content: Buffer.from('x') })],
  ['has another shape', () => Object.assign(mockSaved.copy, { shape: 'older' })],
  // written directly to the collection, without `updatedAt`
  ['no longer adds up to the ledger', () => Object.assign(mockCollections.detail.rows[0], { debit: 90 })],
])('a saved copy that %s is not trusted', async (name, spoil) => {
  jest.useFakeTimers();
  await read();
  await saved();
  clear();
  mockCollections.sale.reads = [];
  spoil();
  const source = await read();
  expect(source.postings.find((row) => row._id === 'd1').debit).toBe(mockCollections.detail.rows[0].debit);
  expect(fullReads('sale')).toBe(1);
});

test('payables read bills and expenses that are paid later, without retention releases', async () => {
  add('bill', { _id: 'b1', status: 'OPEN' });
  add('bill', { _id: 'b2', status: 'OPEN', kind: 'RETENTION_RELEASE' });
  add('expense', { _id: 'e1', payLater: true, journalTransaction: 'j1' });
  add('expense', { _id: 'e2', payLater: false, journalTransaction: 'j1' });
  const source = await read('payable');
  expect([ids(source.documents), ids(source.expenses)]).toEqual([['b1'], ['e1']]);
});
