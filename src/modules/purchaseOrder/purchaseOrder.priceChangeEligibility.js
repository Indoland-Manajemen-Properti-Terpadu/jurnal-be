const { ADVANCE_TYPE, BILLING_SPLIT } = require('../paymentTerm/paymentTerm.constant');
const { SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const { PO_BILLABLE_STATUSES } = require('./purchaseOrder.constant');

/** Whether an unbilled, advance-only invoice may request a CBD PO price change. */
const advanceOnlyPriceChangeEligible = (order) => {
  const term = order && order.termSnapshot;
  if (
    !order ||
    !PO_BILLABLE_STATUSES.includes(order.status) ||
    order.isService ||
    !term ||
    term.advanceType !== ADVANCE_TYPE.FULL
  )
    return false;
  if (term.billingSplit && term.billingSplit !== BILLING_SPLIT.SINGLE) return false;
  return (order.items || []).some(
    (item) =>
      item.schedule &&
      item.schedule.kind === SCHEDULE_KIND.ADVANCE &&
      item.billOnly &&
      Number(item.unitPrice) > 0 &&
      Number(item.quantity) > Number(item.billedQty || 0)
  );
};

module.exports = { advanceOnlyPriceChangeEligible };
