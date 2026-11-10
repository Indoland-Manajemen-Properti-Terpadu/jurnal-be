const {
  splitPayment,
  findSaleItemIndex,
  validateItemAllocation,
  appliedAmount,
} = require('../../../src/modules/salePayment/salePayment.overpayment');

describe('splitPayment', () => {
  test('exact payment has no overpayment', () => {
    expect(splitPayment(1000, 1000)).toEqual({ applied: 1000, overpayment: 0 });
  });

  test('payment above remaining splits into applied and overpayment', () => {
    expect(splitPayment(1500, 1000)).toEqual({ applied: 1000, overpayment: 500 });
  });

  test('payment below remaining applies everything', () => {
    expect(splitPayment(400, 1000)).toEqual({ applied: 400, overpayment: 0 });
  });

  test('float noise below one cent is not an overpayment', () => {
    expect(splitPayment(1000.004, 1000)).toEqual({ applied: 1000, overpayment: 0 });
  });

  test('overpayment is rounded to cents', () => {
    expect(splitPayment(1000.126, 1000).overpayment).toBe(0.13);
  });

  test('applied + overpayment always equals the amount received (journal stays balanced)', () => {
    [
      [1500, 1000],
      [1000.5, 1000],
      [75.25, 75],
    ].forEach(([amount, remaining]) => {
      const { applied, overpayment } = splitPayment(amount, remaining);
      expect(Math.round((applied + overpayment) * 100) / 100).toBe(amount);
    });
  });
});

describe('validateItemAllocation', () => {
  const sale = {
    items: [
      { amount: 1000, paidAmount: 200, product: { external_code: 'ipl_sc' } },
      { amount: 500, paidAmount: 0, product: { external_code: 'water_utility' } },
    ],
  };

  test('accepts amounts within each item unpaid balance', () => {
    expect(
      validateItemAllocation(sale, [
        { productExternalCode: 'ipl_sc', amount: 800 },
        { productExternalCode: 'water_utility', amount: 100 },
      ])
    ).toBeNull();
  });

  test('rejects an amount above the item unpaid balance', () => {
    expect(validateItemAllocation(sale, [{ productExternalCode: 'ipl_sc', amount: 900 }])).toMatch(/melebihi sisa tagihan/);
  });

  test('rejects the same product twice', () => {
    expect(
      validateItemAllocation(sale, [
        { productExternalCode: 'water_utility', amount: 100 },
        { productExternalCode: 'water_utility', amount: 100 },
      ])
    ).toMatch(/lebih dari satu kali/);
  });

  test('falls back to quantity * unitPrice when the item has no amount', () => {
    const noAmount = { items: [{ quantity: 2, unitPrice: 300, paidAmount: 0, product: { external_code: 'x' } }] };
    expect(validateItemAllocation(noAmount, [{ productExternalCode: 'x', amount: 600 }])).toBeNull();
    expect(validateItemAllocation(noAmount, [{ productExternalCode: 'x', amount: 601 }])).not.toBeNull();
  });

  test('unknown product codes are left to the caller', () => {
    expect(validateItemAllocation(sale, [{ productExternalCode: 'nope', amount: 1 }])).toBeNull();
  });
});

describe('appliedAmount', () => {
  test('is the amount minus the overpayment (what sale.paidAmount moved by)', () => {
    expect(appliedAmount({ amount: 1500, overpaymentAmount: 500 })).toBe(1000);
  });

  test('payments created before overpayment existed have no overpayment', () => {
    expect(appliedAmount({ amount: 700 })).toBe(700);
  });
});

describe('items without a product external code (not created by proapps)', () => {
  const sale = {
    items: [
      { _id: 'a1', amount: 1000, paidAmount: 0, product: { name: 'Sewa' } },
      { _id: 'a2', amount: 500, paidAmount: 100, product: { name: 'Parkir', external_code: 'parking' } },
      { _id: 'a3', amount: 700, paidAmount: 0, product: { name: 'Sewa' } },
    ],
  };

  test('finds an item by its own id', () => {
    expect(findSaleItemIndex(sale, { saleItem: 'a1' })).toBe(0);
    expect(findSaleItemIndex(sale, { saleItem: 'a3' })).toBe(2);
  });

  test('also accepts the id exposed as `id` by API responses', () => {
    expect(findSaleItemIndex({ items: [{ id: 'z9' }] }, { saleItem: 'z9' })).toBe(0);
  });

  test('falls back to the product external code', () => {
    expect(findSaleItemIndex(sale, { productExternalCode: 'parking' })).toBe(1);
  });

  test('the id wins over the code, and unknown references are -1', () => {
    expect(findSaleItemIndex(sale, { saleItem: 'a1', productExternalCode: 'parking' })).toBe(0);
    expect(findSaleItemIndex(sale, { saleItem: 'nope' })).toBe(-1);
    expect(findSaleItemIndex(sale, {})).toBe(-1);
  });

  test('allocation by id respects each item balance', () => {
    expect(
      validateItemAllocation(sale, [
        { saleItem: 'a1', amount: 1000 },
        { saleItem: 'a2', amount: 400 },
      ])
    ).toBeNull();
    expect(validateItemAllocation(sale, [{ saleItem: 'a2', amount: 401 }])).toMatch(/melebihi sisa tagihan/);
  });

  test('two lines for the same sale item are rejected, even when one uses the id and one the code', () => {
    expect(
      validateItemAllocation(sale, [
        { saleItem: 'a2', amount: 10 },
        { productExternalCode: 'parking', amount: 10 },
      ])
    ).toMatch(/lebih dari satu kali/);
  });
});
