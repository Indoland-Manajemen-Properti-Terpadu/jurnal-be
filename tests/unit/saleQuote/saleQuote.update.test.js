const { resolveDiscount, buildUpdateSet } = require('../../../src/modules/saleQuote/saleQuote.logic');

const errorCode = (fn) => {
  try {
    fn();
  } catch (e) {
    return e.code;
  }
  return null;
};

describe('resolveDiscount (body merged with the stored quote)', () => {
  const stored = { discountType: 'percentage', discountValue: 10 };

  test('a value over 100 on a stored percentage discount is rejected', () => {
    expect(errorCode(() => resolveDiscount({ discountValue: 150 }, stored))).toBe('INVALID_DISCOUNT');
  });

  test('switching a large nominal discount to percentage is rejected', () => {
    const nominal = { discountType: 'nominal', discountValue: 500000 };
    expect(errorCode(() => resolveDiscount({ discountType: 'percentage' }, nominal))).toBe('INVALID_DISCOUNT');
  });

  test('a nominal discount above 100 is fine', () => {
    const nominal = { discountType: 'nominal', discountValue: 500000 };
    expect(resolveDiscount({ discountValue: 600000 }, nominal)).toEqual({ discountType: 'nominal', discountValue: 600000 });
  });

  test('an empty body keeps the stored discount', () => {
    expect(resolveDiscount({}, stored)).toEqual(stored);
  });

  test('removing the discount type clears the value', () => {
    expect(resolveDiscount({ discountType: null }, stored)).toEqual({ discountType: null, discountValue: 0 });
  });
});

describe('buildUpdateSet', () => {
  const priced = { subtotal: 100, total: 100 };

  test('leaves paymentTerm out when the body does not send it', () => {
    const set = buildUpdateSet({ memo: 'x' }, priced, 'user1');
    expect(set).not.toHaveProperty('paymentTerm');
    expect(set).toMatchObject({ memo: 'x', subtotal: 100, total: 100, updatedBy: 'user1' });
  });

  test('an empty paymentTerm clears it', () => {
    expect(buildUpdateSet({ paymentTerm: '' }, priced, 'u').paymentTerm).toBeNull();
    expect(buildUpdateSet({ paymentTerm: null }, priced, 'u').paymentTerm).toBeNull();
  });

  test('a paymentTerm id is kept', () => {
    expect(buildUpdateSet({ paymentTerm: 'abc' }, priced, 'u').paymentTerm).toBe('abc');
  });
});
