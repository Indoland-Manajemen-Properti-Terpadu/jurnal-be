const mongoose = require('mongoose');
const { SaleOrder } = require('../../../src/modules/saleOrder/saleOrder.model');
const { getSaleOrders } = require('../../../src/modules/saleOrder/saleOrder.service');

jest.mock('../../../src/modules/saleOrder/saleOrder.model', () => ({
  SaleOrder: { paginate: jest.fn(), aggregate: jest.fn() },
}));
jest.mock('../../../src/modules/setting/setting.service', () => ({ getDecimalPrecision: async () => 2 }));
jest.mock('../../../src/config/logger', () => ({ info: jest.fn(), warn: jest.fn() }));

test('order summary matches MongoDB ids and period across tabs, independent of pagination', async () => {
  const site = new mongoose.Types.ObjectId();
  const customer = new mongoose.Types.ObjectId();
  SaleOrder.paginate.mockResolvedValue({ results: [] });
  SaleOrder.aggregate.mockResolvedValue([
    { _id: 'CONFIRMED', count: 1, amount: 500000 },
    { _id: 'PARTIALLY_INVOICED', count: 2, amount: 777000 },
  ]);
  const result = await getSaleOrders(String(site), {
    customer: String(customer),
    tab: 'finished',
    startDate: '2026-12-01',
    endDate: '2026-12-31',
  });
  expect(SaleOrder.aggregate.mock.calls[0][0][0].$match).toEqual({
    site,
    customer,
    deleted: false,
    transactionDate: { $gte: new Date('2026-12-01'), $lt: new Date('2027-01-01') },
  });
  expect(result.summary).toMatchObject({
    ready: { count: 1, amount: 500000 },
    partial: { count: 2, amount: 777000 },
    counts: { running: 3 },
  });
});
