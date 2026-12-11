const {
  hasPostedReturn,
  changesAmounts,
  remainingWithoutLateFee,
} = require('../../../src/modules/saleReturn/saleReturn.logic');

describe('hasPostedReturn', () => {
  test('is true when the invoice was cut by a return', () => {
    expect(hasPostedReturn({ returnedAmount: 300, items: [] })).toBe(true);
  });

  test('is true for a credit-only return, which cuts no amount but marks the returned quantity', () => {
    expect(hasPostedReturn({ returnedAmount: 0, items: [{ returnedQty: 0 }, { returnedQty: 1 }] })).toBe(true);
  });

  test('is false for an invoice nothing was returned from, also when the fields are missing', () => {
    expect(hasPostedReturn({ returnedAmount: 0, items: [{ returnedQty: 0 }] })).toBe(false);
    expect(hasPostedReturn({})).toBe(false);
    expect(hasPostedReturn({ items: [{}] })).toBe(false);
  });
});

describe('changesAmounts', () => {
  test.each([
    ['items'],
    ['discountType'],
    ['discountValue'],
    ['withholdingType'],
    ['withholdingValue'],
    ['withholdingAccount'],
    ['isPriceIncludeTax'],
  ])('an update with %s changes what the invoice is worth', (field) => {
    expect(changesAmounts({ [field]: field === 'items' ? [{ quantity: 1 }] : 0 })).toBe(true);
  });

  test('a memo, a message or a reference does not', () => {
    expect(changesAmounts({ memo: 'x', message: 'y', customerRefNumber: 'z', billingAddress: 'a' })).toBe(false);
    expect(changesAmounts({})).toBe(false);
  });

  test('a field that is not sent (undefined) does not count', () => {
    expect(changesAmounts({ items: undefined, memo: 'x' })).toBe(false);
  });
});

describe('remainingWithoutLateFee', () => {
  test('the unpaid late fee is not part of what a return can take off', () => {
    expect(remainingWithoutLateFee({ remainingAmount: 50, lateFeeAmount: 10, lateFeePaidAmount: 0 })).toBe(40);
  });

  test('a paid late fee leaves the remaining as it is', () => {
    expect(remainingWithoutLateFee({ remainingAmount: 50, lateFeeAmount: 10, lateFeePaidAmount: 10 })).toBe(50);
  });

  test('never goes below zero and works without a late fee', () => {
    expect(remainingWithoutLateFee({ remainingAmount: 5, lateFeeAmount: 10, lateFeePaidAmount: 0 })).toBe(0);
    expect(remainingWithoutLateFee({ remainingAmount: 70 })).toBe(70);
  });
});
