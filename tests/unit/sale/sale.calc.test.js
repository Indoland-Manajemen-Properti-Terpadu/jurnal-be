const { allocate, computeSaleTotals, buildSaleItemJournalLines } = require('../../../src/modules/sale/sale.calc');

test('prices additive and deductible taxes on each sale line', () => {
  const result = computeSaleTotals({
    items: [{
      quantity: 1,
      unitPrice: 10000,
      taxes: [
        { id: 'ppn', name: 'PPN 11%', rate: 0.11, effect: 'add' },
        { id: 'pph', name: 'PPh 23', rate: 0.02, effect: 'deduct' },
      ],
    }],
  });
  expect(result.items[0].taxBreakdown).toEqual([
    { tax: 'ppn', name: 'PPN 11%', rate: 0.11, effect: 'add', amount: 1100 },
    { tax: 'pph', name: 'PPh 23', rate: 0.02, effect: 'deduct', amount: 200 },
  ]);
  expect(result.finalAmount).toBe(10900);
  expect(result.taxAmount).toBe(1100);
  expect(result.withholdingAmount).toBe(200);
});

const sum = (list, key) => Math.round(list.reduce((acc, i) => acc + i[key], 0) * 100) / 100;

describe('allocate', () => {
  test('shares add up to the total and follow the weights', () => {
    expect(allocate(100, [1, 1, 1]).reduce((a, b) => a + b, 0)).toBe(100);
    expect(allocate(10, [3, 1])).toEqual([8, 2]);
  });
  test('nothing to share', () => {
    expect(allocate(0, [5, 5])).toEqual([0, 0]);
    expect(allocate(10, [0, 0])).toEqual([0, 0]);
  });
});

describe('computeSaleTotals', () => {
  test('PPN is charged on the amount after discount (percentage)', () => {
    const r = computeSaleTotals({
      items: [{ quantity: 1, unitPrice: 1000000, taxRate: 0.11 }],
      discountType: 'percentage',
      discountValue: 10,
    });
    expect(r.subtotal).toBe(1000000);
    expect(r.discountAmount).toBe(100000);
    expect(r.taxAmount).toBe(99000);
    expect(r.total).toBe(999000);
    expect(r.finalAmount).toBe(999000);
  });

  test('nominal discount is shared over items by amount and each item taxes its own DPP', () => {
    const r = computeSaleTotals({
      items: [
        { quantity: 1, unitPrice: 600, taxRate: 0.1 },
        { quantity: 1, unitPrice: 400, taxRate: 0 },
      ],
      discountType: 'nominal',
      discountValue: 100,
    });
    expect(r.items.map((i) => i.discountAmount)).toEqual([60, 40]);
    expect(r.items.map((i) => i.taxAmount)).toEqual([54, 0]);
    expect(r.taxAmount).toBe(54);
    expect(r.total).toBe(954);
  });

  test('price including tax: discount comes off the price without tax', () => {
    const r = computeSaleTotals({
      items: [{ quantity: 1, unitPrice: 1110, taxRate: 0.11 }],
      isPriceIncludeTax: true,
      discountType: 'percentage',
      discountValue: 10,
    });
    expect(r.subtotal).toBe(1000);
    expect(r.discountAmount).toBe(100);
    expect(r.taxAmount).toBe(99);
    expect(r.total).toBe(999);
  });

  test('discount cannot exceed the subtotal', () => {
    const r = computeSaleTotals({
      items: [{ quantity: 1, unitPrice: 500, taxRate: 0.11 }],
      discountType: 'nominal',
      discountValue: 9999,
    });
    expect(r.discountAmount).toBe(500);
    expect(r.taxAmount).toBe(0);
    expect(r.finalAmount).toBe(0);
    const p = computeSaleTotals({
      items: [{ quantity: 1, unitPrice: 500 }],
      discountType: 'percentage',
      discountValue: 150,
    });
    expect(p.discountAmount).toBe(500);
  });

  test('withholding is taken from the DPP after discount', () => {
    const r = computeSaleTotals({
      items: [{ quantity: 1, unitPrice: 1000000, taxRate: 0.11 }],
      discountType: 'percentage',
      discountValue: 10,
      withholdingType: 'percentage',
      withholdingValue: 2,
    });
    expect(r.withholdingAmount).toBe(18000);
    expect(r.finalAmount).toBe(981000);
  });

  test('items always add up to the header, also with rounding leftovers', () => {
    const r = computeSaleTotals({
      items: [
        { quantity: 3, unitPrice: 33.33, taxRate: 0.11 },
        { quantity: 1, unitPrice: 10.01, taxRate: 0.11 },
        { quantity: 7, unitPrice: 1.17, taxRate: 0 },
      ],
      discountType: 'nominal',
      discountValue: 10,
      withholdingType: 'nominal',
      withholdingValue: 3,
    });
    expect(sum(r.items, 'amount')).toBe(r.subtotal);
    expect(sum(r.items, 'discountAmount')).toBe(r.discountAmount);
    expect(sum(r.items, 'taxAmount')).toBe(r.taxAmount);
    expect(sum(r.items, 'withholdingAmount')).toBe(r.withholdingAmount);
    expect(r.finalAmount).toBe(Math.round((r.subtotal - r.discountAmount + r.taxAmount - r.withholdingAmount) * 100) / 100);
  });

  test('without discount and withholding the result matches the plain calculation', () => {
    const r = computeSaleTotals({ items: [{ quantity: 2, unitPrice: 500, taxRate: 0.11 }] });
    expect(r).toMatchObject({
      subtotal: 1000,
      discountAmount: 0,
      taxAmount: 110,
      total: 1110,
      withholdingAmount: 0,
      finalAmount: 1110,
    });
  });
});

describe('buildSaleItemJournalLines', () => {
  test('debits a deductible tax account and credits an additive tax account', () => {
    const lines = buildSaleItemJournalLines({
      item: {
        amount: 10000,
        taxAmount: 1100,
        withholdingAmount: 200,
        taxBreakdown: [
          { tax: 'ppn', name: 'PPN 11%', effect: 'add', amount: 1100 },
          { tax: 'pph', name: 'PPh 23', effect: 'deduct', amount: 200 },
        ],
      },
      accounts: {
        receivable: 'AR',
        revenue: 'REV',
        lineTaxes: new Map([['ppn', 'PPN_KELUARAN'], ['pph', 'PPH_DIBAYAR_DIMUKA']]),
      },
      label: 'Sale X',
    });
    expect(lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ account: 'AR', debit: 10900 }),
      expect.objectContaining({ account: 'PPH_DIBAYAR_DIMUKA', debit: 200 }),
      expect.objectContaining({ account: 'REV', credit: 10000 }),
      expect.objectContaining({ account: 'PPN_KELUARAN', credit: 1100 }),
    ]));
  });
  const accounts = { receivable: 'AR', revenue: 'REV', tax: 'TAX', discount: 'DISC', withholding: 'WH' };

  test('posts discount and withholding and balances', () => {
    const lines = buildSaleItemJournalLines({
      item: { amount: 1000, discountAmount: 100, taxAmount: 99, withholdingAmount: 18 },
      accounts,
      label: 'Sale X',
    });
    const byAccount = Object.fromEntries(lines.map((l) => [l.account, l]));
    expect(byAccount.AR.debit).toBe(981);
    expect(byAccount.DISC.debit).toBe(100);
    expect(byAccount.WH.debit).toBe(18);
    expect(byAccount.REV.credit).toBe(1000);
    expect(byAccount.TAX.credit).toBe(99);
  });

  test('leaves out accounts that are not used and needs none for them', () => {
    const lines = buildSaleItemJournalLines({
      item: { amount: 500, taxAmount: 0 },
      accounts: { receivable: 'AR', revenue: 'REV' },
      label: 'Sale X',
    });
    expect(lines.map((l) => l.account)).toEqual(['AR', 'REV']);
  });

  test('throws when a needed account is missing', () => {
    expect(() =>
      buildSaleItemJournalLines({
        item: { amount: 1000, discountAmount: 100 },
        accounts: { receivable: 'AR', revenue: 'REV' },
        label: 'Sale X',
      })
    ).toThrow(/diskon penjualan/);
  });
});
