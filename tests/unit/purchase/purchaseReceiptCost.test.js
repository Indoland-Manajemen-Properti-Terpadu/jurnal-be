const { receiptCostOf } = require('../../../src/modules/goodsReceipt/goodsReceipt.cost');
const { accrualToClear } = require('../../../src/modules/purchaseBill/purchaseBill.accrual');
const { buildReceiptJournalLines } = require('../../../src/modules/goodsReceipt/goodsReceipt.journal');
const {
  buildBillJournalLines,
  hasInventoryPriceVariance,
} = require('../../../src/modules/purchaseBill/purchaseBill.journal');

const stocked = { isInventory: true };

describe('inventory receipt discount costing (PRO-110)', () => {
  test.each([false, true])('reported totals stay net through receipt and bill (separate freight: %s)', (freightSeparate) => {
    // Aggregate equivalent of Raga's Rp1,226,000 receipt with Rp96,000 agreed PO discount.
    const poItem = {
      quantity: 10,
      amount: 1200000,
      discountAmount: 96000,
      freightAmount: 26000,
      receivedQty: 0,
      clearedQty: 0,
      accrualClearedAmount: 0,
    };
    const cost = receiptCostOf(poItem, 10, { ...stocked, freightSeparate });
    expect(cost).toEqual({ goods: 1104000, freight: 26000, accrualAmount: 1130000 });
    const receipt = buildReceiptJournalLines({
      items: [{ account: '1-10300', amount: cost.accrualAmount }],
      accrualAccount: 'BDBD',
      description: 'FPB',
    });
    const { cleared } = accrualToClear({ ...poItem, accruedAmount: cost.accrualAmount }, 10, {
      freightSeparate,
      capitalizeDiscount: true,
    });
    const items = [
      {
        expenseAccount: '1-10300',
        isInventory: true,
        capitalizeDiscount: true,
        amount: poItem.amount,
        discountAmount: poItem.discountAmount,
        freightAmount: freightSeparate ? 0 : poItem.freightAmount,
        accrualCleared: cleared,
      },
      ...(freightSeparate ? [{ amount: 26000, capitalizeDiscount: true, accrualCleared: 26000 }] : []),
    ];
    expect(hasInventoryPriceVariance(items)).toBe(false);
    const bill = buildBillJournalLines({
      items,
      accounts: { payable: 'AP', accrual: 'BDBD' },
      amounts: { finalAmount: 1130000 },
      description: 'FKT',
    });
    expect(receipt.find((line) => line.account === '1-10300').debit).toBe(1130000);
    expect(bill).toEqual([
      { account: 'BDBD', description: 'FKT', debit: 1130000, credit: 0 },
      { account: 'AP', description: 'FKT', debit: 0, credit: 1130000 },
    ]);
  });

  test('partial receipts and bills take the rounding residual exactly once', () => {
    const item = {
      quantity: 3,
      amount: 100,
      discountAmount: 10,
      freightAmount: 1,
      receivedQty: 0,
      accruedAmount: 0,
      clearedQty: 0,
      accrualClearedAmount: 0,
    };
    const costs = [];
    const cleared = [];
    for (let index = 0; index < 3; index += 1) {
      const cost = receiptCostOf(item, 1, stocked);
      item.receivedQty += 1;
      item.accruedAmount += cost.accrualAmount;
      costs.push(cost.accrualAmount);
      const bill = accrualToClear(item, 1, { capitalizeDiscount: true });
      item.clearedQty = bill.clearedQty;
      item.accrualClearedAmount += bill.cleared;
      cleared.push(bill.cleared);
    }
    expect(costs).toEqual([30.33, 30.34, 30.33]);
    expect(cleared).toEqual(costs);
    expect(item.accruedAmount).toBeCloseTo(91);
    expect(item.accrualClearedAmount).toBeCloseTo(91);
  });

  test('a new partial receipt never catches up the discount of legacy gross receipts', () => {
    const cost = receiptCostOf(
      {
        quantity: 10,
        amount: 1000,
        discountAmount: 100,
        freightAmount: 50,
        receivedQty: 5,
        accruedAmount: 525,
      },
      5,
      stocked
    );
    expect(cost).toEqual({ goods: 450, freight: 25, accrualAmount: 475 });
  });

  test('a revised order uses the unbilled price basis and remaining freight', () => {
    const cost = receiptCostOf(
      {
        quantity: 10,
        amount: 1120,
        discountAmount: 112,
        receivedQty: 6,
        billingBasis: { quantity: 6, amount: 720, discountAmount: 72 },
        freightAmount: 100,
        freightAccruedAmount: 20,
      },
      2,
      { ...stocked, freightSeparate: true }
    );
    expect(cost).toEqual({ goods: 216, freight: 40, accrualAmount: 256 });
  });

  test('expense discounts keep their existing separate discount account treatment', () => {
    const item = { quantity: 10, amount: 1000, discountAmount: 100, freightAmount: 50 };
    expect(receiptCostOf(item, 10)).toEqual({ goods: 1000, freight: 50, accrualAmount: 1050 });
    expect(receiptCostOf(item, 10, { freightSeparate: true })).toEqual({ goods: 1000, freight: 0, accrualAmount: 1000 });
  });

  test('fully discounted inventory can still accrue freight without a fictitious goods cost', () => {
    expect(receiptCostOf({ quantity: 1, amount: 100, discountAmount: 100, freightAmount: 5 }, 1, stocked)).toEqual({
      goods: 0,
      freight: 5,
      accrualAmount: 5,
    });
  });
});
