jest.mock('mongoose', () => ({
  Types: {
    ObjectId: function ObjectId(id) {
      return id;
    },
  },
  models: { Contact: { find: jest.fn() } },
}));
jest.mock('../../../src/modules/agingReport/agingReport.service', () => ({ getSnapshot: jest.fn(), getReport: jest.fn() }));
jest.mock('../../../src/modules/sale/sale.receivables.snapshot', () => ({ getReceivableSnapshot: jest.fn() }));
jest.mock('../../../src/modules/sale/sale.model', () => ({
  Sale: { collection: { name: 'sales' }, aggregate: jest.fn(), find: jest.fn() },
}));
jest.mock('../../../src/modules/salePayment/salePayment.model', () => ({ SalePayment: { aggregate: jest.fn() } }));
jest.mock('../../../src/modules/saleReturn/saleReturn.model', () => ({ SaleReturn: { aggregate: jest.fn() } }));
jest.mock('../../../src/modules/saleOrder/saleOrder.model', () => ({
  SaleOrder: { find: jest.fn(), countDocuments: jest.fn() },
}));
jest.mock('../../../src/modules/saleOrder/saleOrder.logic', () => ({ buildInvoiceList: jest.fn() }));
jest.mock('../../../src/modules/contact/contact.model', () => ({ Contact: { find: jest.fn(), findOne: jest.fn() } }));
jest.mock('../../../src/modules/purchaseBill/purchaseBill.model', () => ({ PurchaseBill: { find: jest.fn() } }));
jest.mock('../../../src/modules/purchasePayment/paymentRequest.model', () => ({
  PurchasePaymentRequest: { aggregate: jest.fn() },
}));
jest.mock('../../../src/modules/purchaseReturn/purchaseReturn.model', () => ({ PurchaseReturn: { aggregate: jest.fn() } }));
const mongoose = require('mongoose');
const service = require('../../../src/modules/agingReport/agingReport.service');
const ar = require('../../../src/modules/sale/sale.receivables');
const { getReceivableSnapshot } = require('../../../src/modules/sale/sale.receivables.snapshot');
const ap = require('../../../src/modules/purchaseBill/purchaseBill.report');
const { SaleReturn } = require('../../../src/modules/saleReturn/saleReturn.model');
const { SalePayment } = require('../../../src/modules/salePayment/salePayment.model');
const { SaleOrder } = require('../../../src/modules/saleOrder/saleOrder.model');
const { Contact } = require('../../../src/modules/contact/contact.model');
const { PurchasePaymentRequest } = require('../../../src/modules/purchasePayment/paymentRequest.model');
const { PurchaseReturn } = require('../../../src/modules/purchaseReturn/purchaseReturn.model');
const { buildMatrix } = require('../../../src/modules/agingReport/agingReport.calc');
const { agingReportFixture } = require('../../fixtures/agingReport.fixture');

const query = (value) => ({
  setOptions: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  sort: jest.fn().mockReturnThis(),
  limit: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(value),
});
let snapshot;
beforeEach(() => {
  jest.clearAllMocks();
  const fixture = agingReportFixture('receivable', 4, 6);
  fixture.invoices = fixture.invoices.map((invoice, index) => ({
    ...invoice,
    remainingAmount: index === 0 ? -30 : 100.00004,
    metadata: { status: 'PARTIAL_PAID', emails: ['synthetic@example.test'] },
  }));
  snapshot = { ...fixture, ...buildMatrix(fixture.invoices, { precision: 4 }), rawInvoices: fixture.invoices };
  service.getSnapshot.mockResolvedValue(snapshot);
  getReceivableSnapshot.mockResolvedValue(snapshot);
  SaleReturn.aggregate.mockResolvedValue([]);
  SalePayment.aggregate.mockResolvedValue([]);
  Contact.find.mockReturnValue(query([]));
  Contact.findOne.mockReturnValue(query({ _id: 'party', companyName: 'Synthetic', emails: [] }));
  SaleOrder.find.mockReturnValue(query([]));
  SaleOrder.countDocuments.mockResolvedValue(0);
  PurchasePaymentRequest.aggregate.mockResolvedValue([]);
  PurchaseReturn.aggregate.mockResolvedValue([]);
  mongoose.models.Contact.find.mockReturnValue(query([]));
});
test('AR endpoint adapters retain the canonical amount, invoice count, negative values and pagination', async () => {
  const [overview, customers, invoices, drawer] = await Promise.all([
    ar.getOverview('site'),
    ar.getCustomers('site'),
    ar.getInvoices('site', { customer: 'party', limit: 2 }),
    ar.getCustomerDetail('site', 'party'),
  ]);
  expect(overview.summary.total).toEqual({ amount: snapshot.summary.total, count: 6 });
  expect(customers.data.reduce((sum, row) => sum + row.total, 0)).toBeCloseTo(snapshot.summary.total, 4);
  expect(invoices.pagination.total).toBe(6);
  expect(invoices.data).toHaveLength(2);
  expect(drawer.totalReceivable).toBe(snapshot.summary.total);
  expect(drawer.invoices.data.some((invoice) => invoice.remainingAmount < 0)).toBe(true);
  expect(getReceivableSnapshot).toHaveBeenCalledWith('site', { customer: 'party', limit: 2, partyId: 'party' });
});
test('AP keeps negative invoices and does not subtract return credit twice; advances remain separate', async () => {
  PurchasePaymentRequest.aggregate.mockResolvedValue([{ _id: 'p-1', amount: 10 }]);
  PurchaseReturn.aggregate.mockResolvedValue([{ _id: { vendor: 'p-0', settlement: 'DEDUCT' }, amount: 30 }]);
  const result = await ap.getPayablesBySupplier('site', { asOf: new Date('2026-09-30T00:00:00Z') });
  expect(result.totals.totalRemaining).toBe(snapshot.summary.total);
  expect(result.totals.billCount).toBe(snapshot.summary.invoiceCount);
  expect(result.invoices).toHaveLength(6);
  expect(result.invoices.some((invoice) => invoice.remainingAmount < 0)).toBe(true);
  expect(result.totals.credit).toBe(10);
  expect(result.totals.netPayable).toBeCloseTo(snapshot.summary.total - 10, 4);
  expect(service.getSnapshot).toHaveBeenCalledWith('site', 'payable', { asOf: '2026-09-30', partyId: undefined });
});
