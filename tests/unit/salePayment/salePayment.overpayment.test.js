const {
  splitPayment,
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
