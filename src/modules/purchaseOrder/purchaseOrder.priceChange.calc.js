const { round } = require('../../utils/math');
const { proportionalAmount } = require('../purchase/purchase.calc');
const { goodsValueOf } = require('../goodsReceipt/goodsReceipt.cost');

/**
 * Difference between the updated PO value received but not yet cleared by invoices and the amount actually accrued.
 * The old receipt balances must be captured before repricing the Mongoose document.
 * @param {Object} item - repriced PO item
 * @param {Object} previous - `{ receivedQty, clearedQty, accruedAmount, accrualClearedAmount }` before repricing
 * @returns {{ qty: number, amount: number }}
 */
const unbilledPriceAdjustmentOf = (item, previous = {}, { capitalizeDiscount = false } = {}) => {
  const receivedQty = Number(previous.receivedQty) || 0;
  const clearedQty = Number(previous.clearedQty) || 0;
  const qty = Math.max(0, receivedQty - clearedQty);
  const amountOfQty = (quantity) =>
    goodsValueOf(item, quantity, capitalizeDiscount) +
    proportionalAmount(Number(item.freightAmount || 0), Number(item.quantity || 0), quantity);
  const currentUnbilled = round((Number(previous.accruedAmount) || 0) - (Number(previous.accrualClearedAmount) || 0), 2);
  const repricedUnbilled = Math.max(0, round(amountOfQty(receivedQty) - amountOfQty(clearedQty), 2));
  return { qty, amount: round(repricedUnbilled - currentUnbilled, 2) };
};

module.exports = { unbilledPriceAdjustmentOf };
