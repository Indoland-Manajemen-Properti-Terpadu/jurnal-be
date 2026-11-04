const { calculateReturn } = require('../../../src/modules/purchaseReturn/purchaseReturn.calc');
const {
  settledAmount,
  billRemaining,
  billStatusAfterSettlement,
  findTotalVariance,
} = require('../../../src/modules/purchaseBill/purchaseBill.calc');

// a bill of 3 units x 33.333: amount 100, discount 10 (10%), tax 11% of 90 = 9.9, PPh 2% of 90 = 1.8
const makeBill = (overrides = {}) => ({
  items: [{ _id: 'i1', quantity: 3, amount: 100, discountAmount: 10, taxAmount: 9.9, returnedQty: 0 }],
  subtotal: 100,
  discountAmount: 10,
  withholdingAmount: 1.8,
  returnedNet: 0,
  returnedWithholding: 0,
  ...overrides,
});

/** the error a function throws (the tests below check its `code`) */
const thrownBy = (fn) => {
  try {
    fn();
    return {};
  } catch (error) {
    return error;
  }
};

describe('calculateReturn', () => {
  test('returning everything takes back the whole bill', () => {
    const result = calculateReturn(makeBill(), [{ billItem: 'i1', quantity: 3 }]);
    expect(result).toMatchObject({ amount: 100, discountAmount: 10, net: 90, taxAmount: 9.9, withholdingAmount: 1.8 });
    // 90 + 9.9 - 1.8: what the bill owed the vendor
    expect(result.finalAmount).toBe(98.1);
  });

  test('a part is returned in proportion', () => {
    const result = calculateReturn(makeBill(), [{ billItem: 'i1', quantity: 1 }]);
    expect(result.items[0]).toMatchObject({ amount: 33.33, discountAmount: 3.33, taxAmount: 3.3 });
    expect(result.net).toBe(30);
    expect(result.withholdingAmount).toBe(0.6);
    expect(result.finalAmount).toBe(32.7);
  });

  test('returns in parts add up to the whole bill, even with rounding', () => {
    let bill = makeBill();
    const parts = [];
    for (let i = 0; i < 3; i += 1) {
      const result = calculateReturn(bill, [{ billItem: 'i1', quantity: 1 }]);
      parts.push(result);
      bill = makeBill({
        items: [{ ...bill.items[0], returnedQty: bill.items[0].returnedQty + 1 }],
        returnedNet: Math.round((bill.returnedNet + result.net) * 100) / 100,
        returnedWithholding: Math.round((bill.returnedWithholding + result.withholdingAmount) * 100) / 100,
      });
    }
    const total = (field) => Math.round(parts.reduce((sum, p) => sum + p[field], 0) * 100) / 100;
    expect(total('amount')).toBe(100);
    expect(total('discountAmount')).toBe(10);
    expect(total('taxAmount')).toBe(9.9);
    expect(total('withholdingAmount')).toBe(1.8);
    expect(total('finalAmount')).toBe(98.1);
  });

  test('cannot return more than was billed', () => {
    const bill = makeBill({
      items: [{ _id: 'i1', quantity: 3, amount: 100, discountAmount: 10, taxAmount: 9.9, returnedQty: 2 }],
    });
    expect(() => calculateReturn(bill, [{ billItem: 'i1', quantity: 2 }])).toThrow('melebihi');
    expect(thrownBy(() => calculateReturn(bill, [{ billItem: 'i1', quantity: 2 }])).code).toBe('OVER_RETURN');
  });

  test('rejects an unknown or repeated item', () => {
    expect(() => calculateReturn(makeBill(), [{ billItem: 'x', quantity: 1 }])).toThrow('tidak ada di tagihan');
    expect(() =>
      calculateReturn(makeBill(), [
        { billItem: 'i1', quantity: 1 },
        { billItem: 'i1', quantity: 1 },
      ])
    ).toThrow('dobel');
  });

  test('a bill without withholding takes back none', () => {
    const result = calculateReturn(makeBill({ withholdingAmount: 0 }), [{ billItem: 'i1', quantity: 3 }]);
    expect(result.withholdingAmount).toBe(0);
    expect(result.finalAmount).toBe(99.9);
  });
});

describe('bill settlement', () => {
  const bill = (overrides) => ({
    finalAmount: 1000,
    paidAmount: 0,
    returnedAmount: 0,
    creditAppliedAmount: 0,
    ...overrides,
  });

  test('payments, returns and credit all settle a bill', () => {
    const settled = bill({ paidAmount: 300, returnedAmount: 200, creditAppliedAmount: 100 });
    expect(settledAmount(settled)).toBe(600);
    expect(billRemaining(settled)).toBe(400);
    expect(billStatusAfterSettlement(settled)).toBe('PARTIAL_PAID');
  });

  test('a bill nothing has settled is verified, a settled one is paid', () => {
    expect(billStatusAfterSettlement(bill())).toBe('VERIFIED');
    expect(billStatusAfterSettlement(bill({ paidAmount: 700, returnedAmount: 300 }))).toBe('PAID');
  });

  test('the remaining amount is never below zero', () => {
    expect(billRemaining(bill({ paidAmount: 1200 }))).toBe(0);
  });
});

describe('vendor invoice total', () => {
  test('a difference beyond the rounding tolerance is a variance', () => {
    expect(findTotalVariance(111000, 111000)).toEqual([]);
    expect(findTotalVariance(111000, 111000.8)).toEqual([]);
    expect(findTotalVariance(111000, 112500)).toEqual([{ type: 'TOTAL', expected: 111000, actual: 112500 }]);
  });

  test('no invoice total means nothing to compare', () => {
    expect(findTotalVariance(111000, null)).toEqual([]);
    expect(findTotalVariance(111000, undefined)).toEqual([]);
  });
});
