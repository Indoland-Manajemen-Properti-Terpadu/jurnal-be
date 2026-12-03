const { advanceToApply, SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const { round } = require('../../utils/math');

const idOf = (value) => (value && value._id ? value._id : value) || null;
const keyOf = (value) => String(idOf(value) || '');

/**
 * Plan the paid advance requests to apply to this bill for one order, without writing to either document.
 * The same plan is used by invoice preview and by verification.
 */
const planAdvanceApplications = ({ bill, order, requests, remainingAmount, precision = 2 }) => {
  const orderId = keyOf(order);
  const lines = (bill.items || []).filter((line) => keyOf(line.purchaseOrder) === orderId);
  const gross = (line) => Number(line.amount || 0) - Number(line.discountAmount || 0) + Number(line.taxAmount || 0);
  const billAmount = round(
    lines.reduce((sum, line) => sum + gross(line), 0),
    precision
  );
  const advanceBillAmount = round(
    lines
      .filter((line) => {
        const orderItem = (order.items || []).find((item) => keyOf(item) === keyOf(line.purchaseOrderItem));
        return orderItem && orderItem.schedule && orderItem.schedule.kind === SCHEDULE_KIND.ADVANCE;
      })
      .reduce((sum, line) => sum + gross(line), 0),
    precision
  );
  const paid = (requests || []).reduce((sum, request) => sum + Number(request.amount || 0), 0);
  if (!(paid > 0)) return [];

  let toApply = Math.min(
    advanceToApply(
      {
        billAmount,
        orderAmount: Number(order.total) || 0,
        advanceBillAmount,
        paid,
        used: (requests || []).reduce((sum, request) => sum + Number(request.advanceAppliedAmount || 0), 0),
        outside: !!(order.termSnapshot && order.termSnapshot.advanceOutsideInstallments),
      },
      precision
    ),
    Number(remainingAmount) || 0
  );

  const planned = [];
  (requests || []).forEach((request) => {
    const free = round(Number(request.amount || 0) - Number(request.advanceAppliedAmount || 0), precision);
    const amount = Math.min(free, toApply);
    if (amount > 0) {
      planned.push({ request, amount });
      toApply = round(toApply - amount, precision);
    }
  });
  return planned;
};

module.exports = { planAdvanceApplications };
