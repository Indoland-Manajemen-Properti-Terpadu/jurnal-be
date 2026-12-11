const { ADVANCE_TYPE } = require('../paymentTerm/paymentTerm.constant');
const { SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const { proportionalAmount } = require('../purchase/purchase.calc');

/** A CBD invoice covers the price; receiving its zero-value physical line creates no second vendor bill. */
const isPrepaidPhysicalItem = (order, item) =>
  !!(order && order.termSnapshot && order.termSnapshot.advanceType === ADVANCE_TYPE.FULL && item && !item.billOnly) &&
  Number(item.amount) === 0;

const idOf = (value) => String((value && (value._id || value.id)) || value || '');

/** The advance invoice line carrying the price of one zero-value CBD physical line. */
const prepaidAdvanceLineOf = (order, item) => {
  if (!isPrepaidPhysicalItem(order, item) || !item.requestItem) return null;
  return (order.items || []).find(
    (line) =>
      line.billOnly &&
      line.schedule &&
      line.schedule.kind === SCHEDULE_KIND.ADVANCE &&
      idOf(line.requestItem) === idOf(item.requestItem)
  );
};

/** Commercial value of a CBD receipt quantity, even though its physical PO line has amount 0. */
const prepaidValueOf = (order, item, quantity, precision = 2) => {
  const advance = prepaidAdvanceLineOf(order, item);
  return advance && item.quantity > 0 ? proportionalAmount(advance.amount, item.quantity, quantity, precision) : 0;
};

/** Whole-order and cumulative received CBD values used to recognize the paid advance on each FPB. */
const prepaidBasisOf = (order, precision = 2) => {
  if (!order || !order.termSnapshot || order.termSnapshot.advanceType !== ADVANCE_TYPE.FULL) return null;
  const physical = (order.items || []).filter((item) => prepaidAdvanceLineOf(order, item));
  if (!physical.length) return null;
  return {
    total: physical.reduce((sum, item) => sum + Number(prepaidAdvanceLineOf(order, item).amount || 0), 0),
    received: physical.reduce((sum, item) => sum + prepaidValueOf(order, item, item.receivedQty || 0, precision), 0),
  };
};

module.exports = { isPrepaidPhysicalItem, prepaidValueOf, prepaidBasisOf };
