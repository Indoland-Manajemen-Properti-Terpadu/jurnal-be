jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn() }));
const {
  reconstructInvoices,
  futureInvoiceRows,
  reportBounds,
  buildMatrix,
} = require('../../../src/modules/agingReport/agingReport.calc');
const { buildReconciliation } = require('../../../src/modules/agingReport/agingReport.reconciliation');
const {
  customersView,
  invoicesView,
  overviewView,
  receivableSummaryView,
} = require('../../../src/modules/agingReport/agingReport.workbench');
const { selectAccounts } = require('../../../src/modules/agingReport/agingReport.accounts');
const exporter = require('../../../src/modules/agingReport/agingReport.export');
const { agingReportFixture } = require('../../fixtures/agingReport.fixture');

const bounds = reportBounds('2026-11-30', new Date('2026-12-15'));
const document = (id, amount, extra = {}) => ({
  _id: id,
  transactionNumber: id,
  customer: 'party',
  vendor: 'party',
  transactionDate: '2026-11-01',
  dueDate: '2026-11-01',
  status: 'PAID',
  finalAmount: amount,
  remainingAmount: 0,
  journalTransaction: id,
  items: [{ journalTransaction: id }],
  ...extra,
});
const data = (kind = 'receivable') => ({
  kind,
  documents: [document('invoice', 100)],
  payments: [],
  returns: [],
  journals: [{ _id: 'invoice', transactionDate: '2026-11-01' }],
  postings: [
    {
      journalId: 'invoice',
      account: 'control',
      debit: kind === 'receivable' ? 100 : 0,
      credit: kind === 'payable' ? 100 : 0,
    },
  ],
  accountIds: new Set(['control']),
  contacts: [{ _id: 'party', companyName: 'Synthetic' }],
  bounds,
});
const assertExplained = (input, reconstructed, precision = 4) => {
  const ledgerBalance = input.postings
    .filter((row) => input.accountIds.has(row.account))
    .reduce((sum, row) => sum + (input.kind === 'receivable' ? 1 : -1) * ((row.debit || 0) - (row.credit || 0)), 0);
  const invoiceBalance = reconstructed.invoices.reduce((sum, row) => sum + row.remainingAmount, 0);
  const diagnostics = buildReconciliation({
    contributions: reconstructed.contributions,
    tradeRows: input.postings.filter((row) => input.accountIds.has(row.account)),
    journals: input.journals,
    accounts: [{ _id: 'control', accountNumber: 'SYNTHETIC-CONTROL' }],
    precision,
    isAr: input.kind === 'receivable',
    invoiceBalance,
    ledgerBalance,
  });
  expect(diagnostics.unexplainedDifference).toBe(0);
  expect(diagnostics.explainedDifference).toBeCloseTo(invoiceBalance - ledgerBalance, precision);
  expect(
    [...diagnostics.journals, ...diagnostics.adjustments].reduce((sum, row) => sum + row.differenceAmount, 0)
  ).toBeCloseTo(invoiceBalance - ledgerBalance, precision);
  return diagnostics;
};
test('journal amounts settle an invoice once despite duplicate documents and inconsistent cached counters', () => {
  const input = data();
  const payment = { sale: 'invoice', journalTransaction: 'pay', amount: 2000, overpaymentAmount: 0 };
  const ret = { sale: 'invoice', journalTransaction: 'ret', status: 'POSTED', appliedToInvoice: 1000 };
  input.payments = [payment, { ...payment }];
  input.returns = [ret, { ...ret }];
  input.journals.push({ _id: 'pay', transactionDate: '2026-11-02' }, { _id: 'ret', transactionDate: '2026-11-03' });
  input.postings.push(
    { journalId: 'pay', account: 'control', credit: 20 },
    { journalId: 'ret', account: 'control', credit: 10 }
  );
  const result = reconstructInvoices(input);
  expect(result.invoices[0]).toMatchObject({ originalAmount: 100, paidAmount: 20, returnedAmount: 10, remainingAmount: 70 });
  expect(result.warnings.filter((row) => row.code === 'DUPLICATE_SETTLEMENT_REFERENCE')).toHaveLength(2);
  expect(assertExplained(input, result).journals).toEqual([]);
});
test('AP multi-invoice payment uses the posted control total and excludes retention release weights', () => {
  const input = data('payable');
  input.documents.push(document('other', 100), document('retention', 50, { kind: 'RETENTION_RELEASE' }));
  input.journals.push({ _id: 'other', transactionDate: '2026-11-01' }, { _id: 'pay', transactionDate: '2026-11-02' });
  input.postings.push(
    { journalId: 'other', account: 'control', credit: 100 },
    { journalId: 'pay', account: 'control', debit: 100 }
  );
  input.payments = [
    {
      journalTransaction: 'pay',
      items: [
        { bill: 'invoice', amount: 800 },
        { bill: 'other', amount: 200 },
        { bill: 'retention', amount: 500 },
      ],
    },
  ];
  const result = reconstructInvoices(input);
  expect(result.invoices.map((row) => row.remainingAmount)).toEqual([20, 80]);
  expect(result.warnings.some((row) => row.code === 'PAYMENT_ALLOCATION_MISMATCH')).toBe(true);
  assertExplained(input, result);
});
test('synthetic bank contamination reproduces a reduced invoice base and is excluded by strict account selection', () => {
  const input = data('payable');
  input.documents[0] = document('invoice', 2440000, { payableAccount: 'control' });
  input.postings = [
    { journalId: 'invoice', account: 'control', credit: 2440000 },
    { journalId: 'invoice', account: 'bank', debit: 2220000 },
  ];
  input.accountIds = selectAccounts(
    'payable',
    [
      { _id: 'control', accountNumber: '2-20100', category: { categoryID: 'AP' } },
      { _id: 'bank', accountNumber: '1-10600', category: { categoryID: 'KB' } },
    ],
    [],
    input.documents,
    [{ mappingAccount: { apAccount: 'bank' } }]
  ).selected;
  const result = reconstructInvoices(input);
  expect(result.invoices[0].originalAmount).toBe(2440000);
  assertExplained(input, result);
});
test.each([0, 4])(
  'workbench cards, customer rows and invoice lists share raw report balances at precision %s',
  (precision) => {
    const input = data();
    input.documents = ['a', 'b', 'c'].map((id) => document(id, 0.4));
    input.journals = input.documents.map((doc) => ({ _id: doc._id, transactionDate: '2026-11-01' }));
    input.postings = input.documents.map((doc) => ({ journalId: doc._id, account: 'control', debit: 0.4 }));
    const result = reconstructInvoices(input);
    const snapshot = {
      ...buildMatrix(result.invoices, { precision }),
      rawInvoices: result.invoices,
      precision,
      asOf: bounds.asOf,
      reconciliation: {},
      futureInvoices: { count: 0, amount: 0 },
    };
    expect(overviewView(snapshot, new Map()).summary.total.amount).toBe(snapshot.totals.total);
    expect(customersView(snapshot).data[0].total).toBe(snapshot.totals.total);
    expect(customersView(snapshot).data[0].aging.days1to30.amount).toBe(snapshot.totals.days1to30);
    expect(invoicesView(snapshot, { limit: 2 }).pagination).toMatchObject({ total: 3, totalPages: 2 });
    expect(invoicesView(snapshot, { page: 2, limit: 2 }).data[0].remainingAmount).toBe(snapshot.invoices[0].remainingAmount);
  }
);
test('missing postings and unrelated control journals explain the difference with the correct sign', () => {
  const input = data();
  input.journals = [{ _id: 'manual', transactionDate: '2026-11-01' }];
  input.postings = [{ journalId: 'manual', account: 'control', debit: 25 }];
  const result = reconstructInvoices(input);
  const diagnostics = assertExplained(input, result);
  expect(diagnostics.journals[0]).toMatchObject({ amount: 25, differenceAmount: -25 });
  expect(diagnostics.adjustments[0].differenceAmount).toBe(100);
});
test('PDF groups repeated warnings once and uses one appendix table even with invoice grouping', () => {
  const report = agingReportFixture('receivable', 4, 100);
  report.groupBy = 'invoice';
  report.warnings = Array.from({ length: 1000 }, () => ({ code: 'MISSING', message: 'Synthetic warning' }));
  const html = exporter.toHtml(report, 'Synthetic');
  expect(html.match(/Synthetic warning/g)).toHaveLength(1);
  expect(html).toContain('1000 kejadian');
  expect(html.match(/<table/g)).toHaveLength(2);
  report.invoices.forEach((invoice) => expect(html).toContain(invoice.transactionNumber));
});

test('today AR workbench retains future invoices while aging and reconciliation exclude them', () => {
  const today = reportBounds();
  const future = new Date(today.end.getTime() + 86400000);
  const docs = [document('future', 30, { transactionDate: future, remainingAmount: 30, status: 'SENT' })];
  const rawFutureInvoices = futureInvoiceRows(docs, [{ _id: 'party', displayName: 'Synthetic' }], today);
  const snapshot = {
    ...buildMatrix([], { precision: 4 }),
    rawInvoices: [],
    rawFutureInvoices,
    isToday: true,
    asOf: today.asOf,
    precision: 4,
    reconciliation: { invoiceBalance: 0 },
    futureInvoices: { count: 1, amount: 30 },
  };
  const overview = overviewView(snapshot, new Map());
  expect(overview.summary.total).toEqual({ amount: 30, count: 1 });
  expect(overview.summary.agingTotal).toEqual({ amount: 0, count: 0 });
  expect(overview.aging.current).toEqual({ amount: 0, count: 0 });
  expect(overview.reconciliation.forward).toMatchObject({ adjustment: -30, invoiceCount: 1, roundingAdjustment: 0 });
  expect(customersView(snapshot).data[0]).toMatchObject({
    total: 30,
    agingTotal: 0,
    futureInvoices: { amount: 30, count: 1 },
  });
  expect(invoicesView(snapshot).data[0]).toMatchObject({ remainingAmount: 30, excludedFromAging: true });
  expect(invoicesView(snapshot, { aging: 'current' }).data).toEqual([]);
  expect(receivableSummaryView(snapshot).total).toEqual({ amount: 30, count: 1 });
  expect(overviewView({ ...snapshot, isToday: false }, new Map()).summary.total.amount).toBe(0);
});

test('future invoice bridge includes display rounding at site precision zero', () => {
  const eligible = { remainingAmount: 0.4, party: { id: 'a' }, daysPastDue: 0, agingBucket: 'current' };
  const future = { remainingAmount: 0.4, party: { id: 'a' }, excludedFromAging: true };
  const overview = overviewView(
    {
      rawInvoices: [eligible],
      rawFutureInvoices: [future],
      isToday: true,
      precision: 0,
      asOf: bounds.asOf,
      summary: { total: 0, invoiceCount: 1, overdue: { amount: 0, count: 0 } },
      reconciliation: {},
      futureInvoices: {},
    },
    new Map()
  );
  expect(overview.summary.total.amount).toBe(1);
  expect(overview.reconciliation.forward).toMatchObject({ adjustment: -1, roundingAdjustment: -1 });
  expect(overview.summary.total.amount + overview.reconciliation.forward.adjustment).toBe(
    overview.summary.agingTotal.amount
  );
  const half = overviewView(
    {
      rawInvoices: [{ ...eligible, remainingAmount: 0.5 }],
      rawFutureInvoices: [],
      isToday: true,
      precision: 0,
      asOf: bounds.asOf,
      summary: { total: 1, invoiceCount: 1, overdue: { amount: 0, count: 0 } },
      reconciliation: {},
      futureInvoices: {},
    },
    new Map()
  );
  expect(half.reconciliation.forward.adjustment).toBe(0);
});
