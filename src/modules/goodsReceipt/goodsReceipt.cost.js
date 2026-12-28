const { round } = require('../../utils/math');
const { proportionalAmount } = require('../purchase/purchase.calc');

/** Cumulative goods value, excluding recoverable taxes and capitalizing only inventory discounts. */
const goodsValueOf = (item, quantity, capitalizeDiscount = false) =>
  round(
    proportionalAmount(Number(item.amount || 0), item.quantity, quantity) -
      (capitalizeDiscount ? proportionalAmount(Number(item.discountAmount || 0), item.quantity, quantity) : 0),
    2
  );

/**
 * Cost of a newly accepted quantity. Running shares take the final rounding residual and never revalue
 * earlier receipts. A revised billing basis excludes quantities already invoiced at an older price.
 */
const receiptCostOf = (item, receivedQty, { isInventory = false, freightSeparate = false } = {}) => {
  const previousQty = Number(item.receivedQty || 0);
  const basis = item.billingBasis || item;
  const before = Math.max(0, previousQty - (Number(item.quantity) - Number(basis.quantity)));
  const goods = round(goodsValueOf(basis, before + receivedQty, isInventory) - goodsValueOf(basis, before, isInventory), 2);
  let freight = 0;
  if (!freightSeparate || isInventory) {
    freight =
      item.freightAccruedAmount !== undefined
        ? round(
            (Math.max(0, Number(item.freightAmount || 0) - item.freightAccruedAmount) * receivedQty) /
              Math.max(receivedQty, Number(item.quantity) - previousQty),
            2
          )
        : round(
            proportionalAmount(Number(item.freightAmount || 0), item.quantity, previousQty + receivedQty) -
              proportionalAmount(Number(item.freightAmount || 0), item.quantity, previousQty),
            2
          );
  }
  return { goods, freight, accrualAmount: round(goods + freight, 2) };
};

module.exports = { goodsValueOf, receiptCostOf };
