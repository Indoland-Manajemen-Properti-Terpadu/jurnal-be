const { round } = require('../../utils/math');
const { proportionalAmount } = require('../purchase/purchase.calc');

/** Clear only the current PO value of the quantity newly billed, preserving earlier bill amounts. */
const accrualToClear = (item, billQuantity, { freightSeparate = false } = {}) => {
  const previousQty = round(item.clearedQty || 0, 4);
  const clearedQty = round(previousQty + billQuantity, 4);
  const lineValue = item.amount + (freightSeparate ? 0 : item.freightAmount || 0);
  const previousShare = proportionalAmount(lineValue, item.quantity, previousQty);
  const nextShare = proportionalAmount(lineValue, item.quantity, clearedQty);
  const expectedForBill = Math.max(0, round(nextShare - previousShare, 2));
  const outstandingAccrual = Math.max(0, round(item.accruedAmount - item.accrualClearedAmount, 2));
  return { clearedQty, cleared: freightSeparate ? expectedForBill : Math.min(expectedForBill, outstandingAccrual) };
};

module.exports = { accrualToClear };
