const { accrualToClear } = require('../../../src/modules/purchaseBill/purchaseBill.accrual');

describe('clear purchase receipt accrual after PO repricing', () => {
  test('clears the new price for the unbilled quantity while preserving the old bill', () => {
    // Ten units were received at 100. Eight were billed at 100. The remaining two were repriced to 90.
    const item = {
      quantity: 10,
      amount: 900,
      freightAmount: 0,
      accruedAmount: 980,
      accrualClearedAmount: 800,
      clearedQty: 8,
    };
    expect(accrualToClear(item, 2)).toEqual({ clearedQty: 10, cleared: 180 });
  });

  test('caps a bill at the accrual remaining from a partial receipt', () => {
    const item = {
      quantity: 10,
      amount: 1000,
      freightAmount: 0,
      accruedAmount: 300,
      accrualClearedAmount: 200,
      clearedQty: 2,
    };
    expect(accrualToClear(item, 2)).toEqual({ clearedQty: 4, cleared: 100 });
  });

  test('does not clear an accrual for a direct PO bill without a receipt', () => {
    const item = {
      quantity: 10,
      amount: 1000,
      freightAmount: 0,
      accruedAmount: 0,
      accrualClearedAmount: 0,
      clearedQty: 0,
    };
    expect(accrualToClear(item, 2)).toEqual({ clearedQty: 2, cleared: 0 });
  });
});
