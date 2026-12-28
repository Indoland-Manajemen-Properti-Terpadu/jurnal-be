const { groupLegacyReceivables, legacyBalanceWarnings } = require('../../../src/modules/sale/saleImport.legacy');

const context = {
  precision: 2,
  products: [
    { _id: 'p1', sellingInfo: { accountReceivable: 'ar1' } },
    { _id: 'p2', sellingInfo: { accountReceivable: 'ar2' } },
  ],
  accounts: [
    { _id: 'ar1', accountNumber: '1-100' },
    { _id: 'ar2', accountNumber: '1-200' },
  ],
  opening: {
    accounts: [
      { account: 'ar1', debit: 80, credit: 0 },
      { account: 'ar2', debit: 40, credit: 0 },
    ],
  },
};
const invoice = {
  payload: { initialPaidAmount: 30 },
  calculated: {
    items: [
      { product: 'p1', amount: 100 },
      { product: 'p2', amount: 50 },
    ],
  },
};

test('splits initial payment by line amount and compares each AR account to published opening balance', () => {
  expect([...groupLegacyReceivables([invoice], context)]).toEqual([
    ['ar1', 80],
    ['ar2', 40],
  ]);
  expect(legacyBalanceWarnings([invoice], context)).toEqual([]);
  expect(
    legacyBalanceWarnings([invoice], {
      ...context,
      opening: {
        accounts: [
          { account: 'ar1', debit: 70 },
          { account: 'ar2', debit: 40 },
        ],
      },
    })
  ).toEqual([expect.objectContaining({ account: '1-100', invoiceBalance: 80, openingBalance: 70 })]);
});
