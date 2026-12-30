jest.mock('../../../src/modules/sale/sale.receivables.snapshot', () => ({ getReceivableSnapshot: jest.fn() }));
jest.mock('../../../src/modules/agingReport/agingReport.service', () => ({
  getReport: jest.fn(),
  getReceivableLedger: jest.fn(),
  ledgerUrl: () => '/ledger',
  FUTURE_RECEIVABLES_MESSAGE: 'future',
}));
const { getReceivableSnapshot } = require('../../../src/modules/sale/sale.receivables.snapshot');
const service = require('../../../src/modules/agingReport/agingReport.service');
const { getReceivableSummaryReport } = require('../../../src/modules/agingReport/agingReport.today');
const { reportBounds } = require('../../../src/modules/agingReport/agingReport.calc');

const today = reportBounds().asOf;
const row = (id, party, remainingAmount) => ({
  id,
  transactionNumber: id,
  party: { id: party, name: party, contactNumber: '' },
  unit: null,
  daysPastDue: 100,
  agingBucket: 'over90',
  originalAmount: 100,
  paidAmount: 100 - remainingAmount,
  returnedAmount: 0,
  creditAppliedAmount: 0,
  remainingAmount,
  metadata: { status: 'SENT' },
});
beforeEach(() => {
  getReceivableSnapshot.mockResolvedValue({
    precision: 0,
    rawInvoices: [row('U189/30L', 'a', 60), row('INV/02', 'b', 100)],
    futureInvoices: { count: 1, amount: 5 },
  });
  service.getReceivableLedger.mockResolvedValue({ balance: 100, accounts: [{ id: 'ar' }] });
});

test('today states the invoice balances of the workbench against the summed ledger', async () => {
  const report = await getReceivableSummaryReport('site', { asOf: today, search: 'u189' });
  expect(report.summary).toMatchObject({ total: 60, invoiceCount: 1 });
  expect(report.rows[0].invoices[0]).toMatchObject({ transactionNumber: 'U189/30L', paidAmount: 40, remainingAmount: 60 });
  // the reconciliation stays that of the whole site, and says it has no detail by not listing any
  expect(report.reconciliation).toMatchObject({
    invoiceBalance: 160,
    ledgerBalance: 100,
    difference: 60,
    status: 'DIFFERENCE',
  });
  expect(report.reconciliation).not.toHaveProperty('journals');
  expect(service.getReport).not.toHaveBeenCalled();
});

test.each([[{ asOf: '2026-01-31' }], [{ asOf: today, tagIds: ['t'] }], [{ asOf: today, untagged: true }]])(
  'a past date or a tag filter gets the full report: %j',
  async (options) => {
    service.getReport.mockResolvedValue('full');
    expect(await getReceivableSummaryReport('site', options)).toBe('full');
    expect(service.getReport).toHaveBeenCalledWith('site', 'receivable', options);
  }
);
