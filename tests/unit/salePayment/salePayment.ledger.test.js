const chain = (rows) => {
  const query = { lean: jest.fn().mockResolvedValue(rows) };
  ['setOptions', 'select', 'populate'].forEach((name) => {
    query[name] = jest.fn(() => query);
  });
  return query;
};
jest.mock('../../../src/modules/saleReturn/saleReturn.model', () => ({ SaleReturn: { find: jest.fn() } }));
jest.mock('../../../src/modules/sale/sale.model', () => ({ Sale: { find: jest.fn() } }));
jest.mock('../../../src/modules/salePayment/salePayment.service', () => ({ getSalePayments: jest.fn() }));

const { SaleReturn } = require('../../../src/modules/saleReturn/saleReturn.model');
const { Sale } = require('../../../src/modules/sale/sale.model');
const { creditEvents } = require('../../../src/modules/salePayment/salePayment.ledger');
const { getSalePayments: schema } = require('../../../src/modules/salePayment/salePayment.validations');

beforeEach(() => {
  SaleReturn.find.mockReturnValue(
    chain([
      {
        _id: 'ret',
        transactionNumber: 'RET/1',
        applications: [{ _id: 'app', sale: 'sale', amount: 300000, appliedAt: new Date('2026-12-15') }],
      },
    ])
  );
  Sale.find.mockReturnValue(chain([{ _id: 'sale', transactionNumber: 'INV/1', customer: { displayName: 'PT QA' } }]));
});

// The route hands over what Joi made of the query: Date objects, not the text in the address.
const events = (query) => creditEvents('site', schema.query.validate(query).value);

test.each([
  ['2025-01-01', '2025-12-31', 0],
  ['2026-11-01', '2026-11-30', 0],
  ['2026-12-01', '2026-12-31', 1],
  ['2026-12-15', '2026-12-15', 1],
  [undefined, '2026-12-14', 0],
  ['2026-12-16', undefined, 0],
  ['2026-12-15', undefined, 1],
])('a customer credit used on 15 Dec 2026 is listed for %s to %s: %i', async (startDate, endDate, count) => {
  expect(await events({ startDate, endDate })).toHaveLength(count);
});

test('without dates every customer credit is listed', async () => {
  expect(await events({})).toHaveLength(1);
});
