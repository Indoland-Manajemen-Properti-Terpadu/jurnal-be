const {
  receiptPolicyErrors,
  directTerm,
  priceChangePolicyError,
} = require('../../../src/modules/purchase/purchase.receiptPolicy');
const { quotationFreight, invoiceFreight, freightShares } = require('../../../src/modules/purchase/purchase.freight');
const { expandOrderLine } = require('../../../src/modules/paymentTerm/paymentTerm.schedule');
const { reconcileBillTaxes } = require('../../../src/modules/purchaseBill/purchaseBill.taxResidual');
const { calculatePurchaseTotals } = require('../../../src/modules/purchase/purchase.calc');
const rules = require('../../../src/modules/purchaseRequest/procurement.rules');

const goods = [{ kind: 'GOODS', quantity: 5 }];
const staged = { advanceType: 'none', billingSplit: 'milestone', installments: 3 };

test('direct policy: services may recur, milestones/retention/stock/mixed require acceptance', () => {
  expect(
    receiptPolicyErrors([{ kind: 'SERVICE' }], { withReceipt: false, termSnapshot: { billingSplit: 'recurring' } })
  ).toEqual([]);
  expect(receiptPolicyErrors(goods, { withReceipt: false }, [{ inventoryInfo: { isTracked: true } }])).toHaveLength(1);
  expect(receiptPolicyErrors([...goods, { kind: 'SERVICE' }], { withReceipt: false })).toHaveLength(1);
  expect(receiptPolicyErrors(goods, { withReceipt: false, termSnapshot: staged })).toHaveLength(1);
  expect(
    receiptPolicyErrors([{ kind: 'SERVICE' }], { withReceipt: false, termSnapshot: { hasRetention: true } })
  ).toHaveLength(1);
  expect(directTerm({ dueBasis: 'receipt_date' }, false).dueBasis).toBe('vendor_invoice_date');
});

test('goods stages are limited by quantity and 24, and keep one physical source line', () => {
  expect(receiptPolicyErrors(goods, { termSnapshot: staged })).toEqual([]);
  [1, 1.5].forEach((quantity) =>
    expect(receiptPolicyErrors([{ kind: 'GOODS', quantity }], { termSnapshot: staged })).not.toEqual([])
  );
  [6, 25].forEach((installments) =>
    expect(receiptPolicyErrors(goods, { termSnapshot: { ...staged, installments } })).not.toEqual([])
  );
  expect(expandOrderLine({ kind: 'GOODS', quantity: 5, unitPrice: 650000 }, staged)).toHaveLength(1);
  expect(receiptPolicyErrors(goods, { termSnapshot: { ...staged, advanceType: 'partial' } })).not.toEqual([]);
});

test.each(['once', 'split', 'perTerm'])('tariff/stops inheritance %s and CBD normalization', (shippingMode) => {
  expect(quotationFreight({ shippingAmount: 320000, shippingMode, termSnapshot: staged })).toMatchObject({
    stops: 3,
    total: shippingMode === 'perTerm' ? 960000 : 320000,
  });
  expect(
    quotationFreight({ shippingAmount: 320000, shippingMode, shippingStops: 3, termSnapshot: { advanceType: 'full' } })
  ).toMatchObject({ stops: 1, mode: 'once', total: 320000 });
});

test('legacy invoice prevents a separate freight charge; void frees its reservation', () => {
  const order = {
    _id: 'po',
    freightAmount: 320000,
    shippingMode: 'once',
    items: [{ _id: 'line', quantity: 5, billedQty: 0 }],
  };
  const lines = [{ purchaseOrder: 'po', purchaseOrderItem: 'line', quantity: 2 }];
  expect(invoiceFreight(order, lines, [{ status: 'VERIFIED', purchaseOrders: ['po'] }])).toBe(0);
  expect(invoiceFreight(order, lines, [{ status: 'VOID', purchaseOrders: ['po'] }])).toBe(320000);
  expect(
    invoiceFreight(order, lines, [
      { status: 'DRAFT', purchaseOrders: ['po'], freightSeparate: true, shipping: [{ poId: 'po', amount: 320000 }] },
    ])
  ).toBe(0);
});

test.each([0, 2, 4])('final quantity absorbs the tax residual at precision %s', (precision) => {
  const tax = { tax: 'vat', rate: 11, dppNumerator: 11, dppDenominator: 12, impact: 'add' };
  const source = calculatePurchaseTotals({ items: [{ quantity: 3, unitPrice: 320000 / 3, taxRules: [tax] }] }, precision)
    .items[0];
  const order = { _id: 'po', items: [{ ...source, _id: 'item', billedQty: 2 }] };
  const priced = calculatePurchaseTotals(
    { items: [{ purchaseOrder: 'po', purchaseOrderItem: 'item', quantity: 1, unitPrice: 320000 / 3, taxRules: [tax] }] },
    precision
  );
  const history = [
    { items: [{ purchaseOrder: 'po', purchaseOrderItem: 'item', taxDetails: [{ ...tax, amount: priced.taxAmount * 2 }] }] },
  ];
  reconcileBillTaxes(priced, new Map([['po', order]]), history, precision);
  expect(Math.round((priced.taxAmount + history[0].items[0].taxDetails[0].amount) * 10 ** precision)).toBe(
    Math.round(source.taxAmount * 10 ** precision)
  );
});

test('discounted DPP preview keeps old amount and separates net/retention/freight', () => {
  const quote = {
    termSnapshot: {
      advanceType: 'partial',
      advancePercent: 30,
      billingSplit: 'single',
      hasRetention: true,
      retentionPercent: 5,
    },
    discountAmount: 20000,
    shippingAmount: 12000,
    lines: [
      {
        requestItem: 'item',
        unitPrice: 340000,
        taxRules: [
          { tax: 'vat', rate: 11, dppNumerator: 11, dppDenominator: 12, impact: 'add' },
          { tax: 'pph', rate: 2, impact: 'deduct' },
        ],
      },
    ],
  };
  const totals = rules.quoteTotals([{ _id: 'item', quantity: 1 }], quote);
  const result = rules.quoteTermSchedule(quote, totals);
  expect(result).toMatchObject({ amount: 320000, dpp: 320000, total: 345866.67 });
  expect(result.rows.map((row) => row.total)).toEqual([103760, 226426.67, 15680]);
});

test('repricing allows plain goods and keeps the DP/retention revision guard', () => {
  expect(priceChangePolicyError({ freightSeparate: true, items: [{ billedQty: 1 }] })).toBeNull();
  expect(priceChangePolicyError({ freightSeparate: true, freightAmount: 320000, items: [{ receivedQty: 2 }] })).toBeNull();
  expect(priceChangePolicyError({ freightSeparate: true, freightAmount: 0, items: [{ receivedQty: 2 }] })).toBeNull();
  expect(priceChangePolicyError({ items: [{ billedQty: 1 }] })).toBeNull();
  expect(priceChangePolicyError({ freightSeparate: true, items: [{ billedQty: 1, billOnly: true }] })).toBeTruthy();
});

test('freight goes to goods only; a service-only SPK uses the shipping expense fallback', () => {
  const goodsItem = { kind: 'GOODS', amount: 100 };
  const service = { kind: 'SERVICE', amount: 300 };
  expect(freightShares({ items: [goodsItem, service] }, 320)).toEqual([{ item: goodsItem, amount: 320 }]);
  expect(freightShares({ items: [service] }, 320)).toEqual([{ item: null, amount: 320 }]);
});
