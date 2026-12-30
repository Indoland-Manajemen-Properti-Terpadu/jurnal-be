const { getReceivableSnapshot } = require('../../../src/modules/sale/sale.receivables.snapshot');
const agingReportService = require('../../../src/modules/agingReport/agingReport.service');
const { Sale } = require('../../../src/modules/sale/sale.model');

jest.mock('../../../src/modules/sale/sale.model', () => ({ Sale: { find: jest.fn() } }));
jest.mock('../../../src/modules/contact/contact.model', () => ({
  Contact: { collection: { find: () => ({ toArray: async () => [{ _id: 'a', displayName: 'Unit A' }] }) } },
}));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: async () => 2 }));
jest.mock('../../../src/modules/agingReport/agingReport.service', () => ({ getSnapshot: jest.fn() }));

const site = '111111111111111111111111';
const invoice = (number, transactionDate, remainingAmount) => ({
  _id: number,
  customer: 'a',
  transactionNumber: number,
  transactionDate: new Date(transactionDate),
  status: 'SENT',
  finalAmount: 100000,
  paidAmount: 100000 - remainingAmount,
  remainingAmount,
});

beforeEach(() => {
  Sale.find.mockReturnValue({
    setOptions: () => ({ lean: async () => [invoice('OLD', '2024-04-01', 60000), invoice('NEXT', '2099-01-01', 100000)] }),
  });
});

test('today reads the invoice balances and keeps future invoices apart', async () => {
  const snapshot = await getReceivableSnapshot(site);
  expect(snapshot.rawInvoices.map((row) => [row.transactionNumber, row.remainingAmount, row.paidAmount])).toEqual([
    ['OLD', 60000, 40000],
  ]);
  expect(snapshot.rawFutureInvoices.map((row) => row.transactionNumber)).toEqual(['NEXT']);
  expect(snapshot.summary.total).toBe(60000);
  expect((await getReceivableSnapshot(site, { search: 'next' })).rawInvoices).toEqual([]);
  expect(agingReportService.getSnapshot).not.toHaveBeenCalled();
});

test('a past date is still rebuilt from the ledger', async () => {
  await getReceivableSnapshot(site, { asOf: '2026-01-31' });
  expect(agingReportService.getSnapshot).toHaveBeenCalledWith(site, 'receivable', { asOf: '2026-01-31' });
});
