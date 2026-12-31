const mongoose = require('mongoose');
const { Sale } = require('../../../src/modules/sale/sale.model');
const { SalePayment } = require('../../../src/modules/salePayment/salePayment.model');
const { SaleReturn } = require('../../../src/modules/saleReturn/saleReturn.model');
const { SaleQuote } = require('../../../src/modules/saleQuote/saleQuote.model');
const { SaleOrder } = require('../../../src/modules/saleOrder/saleOrder.model');
const { Contact } = require('../../../src/modules/contact/contact.model');
const settingService = require('../../../src/modules/setting/setting.service');
const { getSaleOverview } = require('../../../src/modules/sale/saleOverview.service');
const { getSalePaymentSummary } = require('../../../src/modules/salePayment/salePayment.service');

const site = String(new mongoose.Types.ObjectId());
const found = () => {
  const query = { lean: async () => [] };
  query.setOptions = () => query;
  return query;
};

beforeEach(() => {
  [Sale, SalePayment, SaleReturn, SaleQuote, SaleOrder, Contact].forEach((model) =>
    jest.spyOn(model, 'find').mockImplementation(found)
  );
  jest.spyOn(Sale, 'aggregate').mockResolvedValue([]);
  jest.spyOn(SalePayment, 'aggregate').mockResolvedValue([]);
  jest.spyOn(SalePayment, 'distinct').mockResolvedValue([]);
  jest.spyOn(settingService, 'getDecimalPrecision').mockResolvedValue(0);
});

const at = (value) => new Date(value);
const asOf = at('2026-12-31T03:00:00Z');

test.each([
  ['only an end date', { endDate: '2026-11-01' }, { $lt: at('2026-11-01T17:00:00Z') }],
  ['only a start date', { startDate: '2026-11-01' }, { $gte: at('2026-10-31T17:00:00Z') }],
  ['no date', {}, { $gte: at('2026-11-30T17:00:00Z'), $lt: at('2026-12-31T17:00:00Z') }],
])('the sales overview reads the open period of %s', async (_, query, range) => {
  await getSaleOverview(site, query, asOf);
  expect(Sale.find.mock.calls[0][0].transactionDate).toEqual(range);
  expect(SalePayment.find.mock.calls[0][0].paymentDate).toEqual(range);
  // unpaid invoices outside the period lie only beyond the sides that have a date
  expect(Sale.aggregate.mock.calls[0][0][0].$match.$or).toEqual([
    ...(range.$gte ? [{ transactionDate: { $lt: range.$gte } }] : []),
    ...(range.$lt ? [{ transactionDate: { $gte: range.$lt } }] : []),
  ]);
});

test('the payment summary keeps the side without a date open', async () => {
  const sides = async (query) => {
    SalePayment.aggregate.mockClear();
    await getSalePaymentSummary(site, query);
    return Object.keys(SalePayment.aggregate.mock.calls[0][0][0].$match.paymentDate || {});
  };
  expect(await sides({ endDate: '2026-11-01' })).toEqual(['$lte']);
  expect(await sides({ startDate: '2026-11-01' })).toEqual(['$gte']);
  expect(await sides({})).toEqual(['$gte', '$lte']);
  expect(await sides({ period: 'all' })).toEqual([]);
});
