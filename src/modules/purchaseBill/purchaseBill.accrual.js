const { round } = require('../../utils/math');
const { proportionalAmount } = require('../purchase/purchase.calc');
const { goodsValueOf } = require('../goodsReceipt/goodsReceipt.cost');

/** Clear only the current PO value of the quantity newly billed, preserving earlier bill amounts. */
const accrualToClear = (item, billQuantity, { freightSeparate = false, capitalizeDiscount = false } = {}) => {
  const previousQty = round(item.clearedQty || 0, 4);
  const clearedQty = round(previousQty + billQuantity, 4);
  const shareOf = (quantity) =>
    goodsValueOf(item, quantity, capitalizeDiscount) +
    (freightSeparate ? 0 : proportionalAmount(item.freightAmount || 0, item.quantity, quantity));
  const previousShare = shareOf(previousQty);
  const nextShare = shareOf(clearedQty);
  const expectedForBill = Math.max(0, round(nextShare - previousShare, 2));
  const outstandingAccrual = Math.max(0, round(item.accruedAmount - item.accrualClearedAmount, 2));
  return { clearedQty, cleared: freightSeparate ? expectedForBill : Math.min(expectedForBill, outstandingAccrual) };
};

module.exports = { accrualToClear };
