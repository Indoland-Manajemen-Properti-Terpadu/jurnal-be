const { ADVANCE_TYPE } = require('../paymentTerm/paymentTerm.constant');

/** A CBD invoice covers the price; receiving its zero-value physical line creates no second vendor bill. */
const isPrepaidPhysicalItem = (order, item) =>
  !!(order && order.termSnapshot && order.termSnapshot.advanceType === ADVANCE_TYPE.FULL && item && !item.billOnly) &&
  Number(item.amount) === 0;

module.exports = { isPrepaidPhysicalItem };
