const { unbilledPriceAdjustmentOf } = require('../../../src/modules/purchaseOrder/purchaseOrder.priceChange.calc');

describe('unbilled price adjustment calculation', () => {
  test('inventory repricing retains the agreed discount in the unbilled accrual', () => {
    const previous = { receivedQty: 10, clearedQty: 2, accruedAmount: 900, accrualClearedAmount: 180 };
    const item = { quantity: 10, amount: 1200, discountAmount: 120, freightAmount: 0 };
    expect(unbilledPriceAdjustmentOf(item, previous, { capitalizeDiscount: true })).toEqual({ qty: 8, amount: 144 });
  });
  test('adjusts a fully received 50-unit line from Rp60,000 to Rp65,000 by Rp250,000', () => {
    const item = { quantity: 50, amount: 3250000, freightAmount: 0 };
    const previous = {
      receivedQty: 50,
      clearedQty: 0,
      accruedAmount: 3000000,
      accrualClearedAmount: 0,
    };

    expect(unbilledPriceAdjustmentOf(item, previous)).toEqual({ qty: 50, amount: 250000 });
  });

  test('adjusts only the unbilled received quantity after 20 units were invoiced', () => {
    const item = { quantity: 50, amount: 3250000, freightAmount: 0 };
    const previous = {
      receivedQty: 50,
      clearedQty: 20,
      accruedAmount: 3000000,
      accrualClearedAmount: 1200000,
    };

    expect(unbilledPriceAdjustmentOf(item, previous)).toEqual({ qty: 30, amount: 150000 });
  });

  test('does not adjust a line that has no unbilled received quantity', () => {
    const item = { quantity: 50, amount: 3250000, freightAmount: 0 };
    const previous = {
      receivedQty: 50,
      clearedQty: 50,
      accruedAmount: 3000000,
      accrualClearedAmount: 3000000,
    };

    expect(unbilledPriceAdjustmentOf(item, previous)).toEqual({ qty: 0, amount: 0 });
  });
});
