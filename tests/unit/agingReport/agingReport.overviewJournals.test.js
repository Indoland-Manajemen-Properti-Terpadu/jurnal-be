const { overviewJournalPlan, compactJournalRows } = require('../../../src/modules/agingReport/agingReport.overviewJournals');
const { reconstructInvoices } = require('../../../src/modules/agingReport/agingReport.calc');

test('compacted invoice journals preserve raw invoice positions alongside payment and reversal journals', () => {
  const end = new Date('2026-12-22T23:59:59Z');
  const doc = {
    _id: 'invoice',
    customer: 'customer',
    status: 'SENT',
    transactionDate: '2026-01-01',
    dueDate: '2026-02-01',
    items: [{ journalTransaction: 'base1' }, { journalTransaction: 'base2' }],
  };
  const base = [
    { _id: 'base1', sourceType: 'SALE', sourceId: 'invoice', transactionDate: '2026-01-01' },
    { _id: 'base2', sourceType: 'SALE_ADJUSTMENT', sourceId: 'invoice', transactionDate: '2026-02-01' },
  ];
  const exceptional = [
    { _id: 'payment', transactionDate: '2026-03-01', reversedBy: 'reversal' },
    { _id: 'reversal', transactionDate: '2026-04-01', reverses: 'payment' },
  ];
  const settlements = [{ _id: 'p', sale: 'invoice', journalTransaction: 'payment', amount: 30, paymentDate: '2026-03-01' }];
  const postings = [
    { journalId: 'base1', account: 'ar', debit: 100.12345, credit: 0 },
    { journalId: 'base2', account: 'ar', debit: 20.45678, credit: 0 },
    { journalId: 'payment', account: 'ar', debit: 0, credit: 30 },
    { journalId: 'reversal', account: 'ar', debit: 30, credit: 0 },
  ];
  const shared = {
    kind: 'receivable',
    documents: [doc],
    payments: settlements,
    returns: [],
    accountIds: new Set(['ar']),
    contacts: [],
    bounds: { start: end, end },
  };
  const full = reconstructInvoices({ ...shared, journals: [...base, ...exceptional], postings });
  const compact = compactJournalRows([{ _id: 'invoice', amount: 120.58023, postingCount: 2 }], 'ar', end);
  const optimized = reconstructInvoices({
    ...shared,
    journals: [...exceptional, ...compact.journals],
    postings: [...postings.slice(2), ...compact.postings],
  });
  expect(optimized.invoices).toEqual(full.invoices);
});

test('compaction plan leaves reversals, future events and settlement references on the detailed path', () => {
  const plan = overviewJournalPlan({
    site: 's',
    documents: [{ _id: 'i' }],
    payments: [{ journalTransaction: 'p' }],
    returns: [{ refundJournal: 'r', applications: [{ journalTransaction: 'a' }] }],
    accountIds: ['ar'],
    end: new Date(),
    excludedDetailIds: ['superseded'],
    detailCollection: 'details',
  });
  expect(plan.compactMatch).toMatchObject({ reversedBy: null, reverses: null, _id: { $nin: ['p', 'r', 'a'] } });
  const detailRead = plan.pipeline.find((stage) => stage.$unionWith).$unionWith;
  expect(detailRead.coll).toBe('details');
  expect(detailRead.pipeline[0].$match._id).toEqual({ $nin: ['superseded'] });
  expect(compactJournalRows([{ _id: 'i', amount: 0, postingCount: 0 }], 'ar', new Date()).journals).toEqual([]);
});

test('retains invoice journal metadata when control postings are missing on archived legacy documents', () => {
  const end = new Date('2026-12-22');
  const journal = { _id: 'j', transactionDate: new Date('2026-01-01') };
  const doc = {
    _id: 'i',
    customer: 'c',
    status: 'SENT',
    journalTransaction: 'j',
    transactionDate: '2026-01-01',
    finalAmount: 100,
    deleted: true,
  };
  const shared = {
    kind: 'receivable',
    documents: [doc],
    payments: [],
    returns: [],
    contacts: [],
    accountIds: new Set(['ar']),
    bounds: { start: end, end },
  };
  const baseline = reconstructInvoices({ ...shared, journals: [journal], postings: [] });
  const compact = compactJournalRows([{ _id: 'i', postingCount: 0, amount: 0, references: [journal] }], 'ar', end);
  const optimized = reconstructInvoices({ ...shared, ...compact });
  expect(optimized.invoices).toEqual(baseline.invoices);
  expect(optimized.invoices).toHaveLength(1);
});

test('unallocated ledger entries are retained for safety counts but never become invoice balances', () => {
  const compact = compactJournalRows([{ _id: null, amount: 1000, postingCount: 1 }], 'ar', new Date());
  expect(compact.journals).toEqual([]);
  expect(compact.postings).toEqual([]);
});
