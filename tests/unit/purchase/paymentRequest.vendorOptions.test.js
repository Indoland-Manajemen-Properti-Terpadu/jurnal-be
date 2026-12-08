const {
  VENDOR_OPTION_SOURCE,
  vendorOptionsOf,
} = require('../../../src/modules/purchasePayment/paymentRequest.vendorOptions');

const orders = new Map([
  [
    'order-a',
    {
      _id: 'order-a',
      items: [
        { _id: 'advance-a', schedule: { kind: 'ADVANCE' } },
        { _id: 'term-a', schedule: { kind: 'TERM' } },
      ],
    },
  ],
]);
const bill = (id, vendor, remainingAmount, item) => ({
  _id: id,
  vendor,
  remainingAmount,
  items: item ? [{ purchaseOrder: 'order-a', purchaseOrderItem: item }] : [],
});
const bills = [
  bill('dp-1', 'vendor-a', 120.25, 'advance-a'),
  bill('dp-2', 'vendor-a', 30.5, 'advance-a'),
  bill('term-1', 'vendor-a', 200, 'term-a'),
  bill('manual-1', 'vendor-b', 50.25),
  bill('held-fully', 'vendor-b', 25, 'term-a'),
];
const vendorNames = new Map([
  ['vendor-a', 'PT Alfa'],
  ['vendor-b', 'CV Beta'],
]);
const held = new Map([
  ['dp-1', 20.25],
  ['term-1', 80],
  ['held-fully', 25],
]);

test('advance source groups only unpaid DP invoices and subtracts amounts held by other requests', () => {
  expect(vendorOptionsOf({ bills, held, orders, vendorNames, source: VENDOR_OPTION_SOURCE.ADVANCE, precision: 2 })).toEqual([
    { vendor: 'vendor-a', vendorName: 'PT Alfa', billCount: 2, availableAmount: 130.5 },
  ]);
});

test('regular source includes non-DP bills, excludes fully held bills, and uses site precision', () => {
  expect(vendorOptionsOf({ bills, held, orders, vendorNames, source: VENDOR_OPTION_SOURCE.REGULAR, precision: 0 })).toEqual([
    { vendor: 'vendor-b', vendorName: 'CV Beta', billCount: 1, availableAmount: 50 },
    { vendor: 'vendor-a', vendorName: 'PT Alfa', billCount: 1, availableAmount: 120 },
  ]);
});
