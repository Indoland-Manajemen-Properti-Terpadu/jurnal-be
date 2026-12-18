/* eslint-disable no-param-reassign */
const { allocate, proportionalAmount } = require('../purchase/purchase.calc');
const { round } = require('../../utils/math');

const key = (value) => String((value && (value._id || value.id)) || value || '');

/** The last billed quantity takes the immutable PO tax residual, including draft reservations and excluding voids. */
const reconcileBillTaxes = (priced, orders, history, precision) => {
  const groups = new Map();
  priced.items
    .filter((item) => item.purchaseOrderItem)
    .forEach((item) => {
      const id = `${key(item.purchaseOrder)}:${key(item.purchaseOrderItem)}`;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(item);
    });
  groups.forEach((items) => {
    const order = orders.get(key(items[0].purchaseOrder));
    const source = order.items.find((item) => key(item) === key(items[0].purchaseOrderItem));
    const basis = source.billingBasis || source;
    const prior = history
      .filter((bill) => bill.status !== 'VOID')
      .flatMap((bill) => bill.items || [])
      .filter(
        (item) =>
          key(item.purchaseOrder) === key(order) &&
          key(item.purchaseOrderItem) === key(source) &&
          Number(item.priceRevision || 0) === Number(source.priceRevision || 0)
      );
    const reservedQty = source.billingBasis
      ? prior.reduce((sum, item) => sum + Number(item.quantity || 0), 0)
      : Number(source.billedQty || 0);
    const cumulativeQty = reservedQty + items.reduce((sum, item) => sum + item.quantity, 0);
    const setShares = (field, sourceAmount) => {
      const remaining = round(
        proportionalAmount(sourceAmount || 0, basis.quantity, cumulativeQty, precision) -
          prior.reduce((sum, item) => sum + Number(item[field] || 0), 0),
        precision
      );
      const shares = allocate(
        Math.abs(remaining),
        items.map((item) => item.quantity),
        precision
      );
      items.forEach((item, index) => {
        item[field] = shares[index] * (remaining < 0 ? -1 : 1);
      });
    };
    setShares('amount', basis.amount);
    setShares('discountAmount', basis.discountAmount);
    setShares('retentionAmount', basis.schedule && basis.schedule.retentionAmount);
    (basis.taxDetails || []).forEach((tax) => {
      const matching = (item) =>
        (item.taxDetails || []).find((detail) => key(detail.tax) === key(tax.tax) && detail.impact === tax.impact);
      const retainedBase =
        tax.impact === 'deduct'
          ? (Number((basis.schedule && basis.schedule.retentionAmount) || 0) * Number(tax.dppNumerator || 1)) /
            Number(tax.dppDenominator || 1)
          : 0;
      const target = round(tax.amount + (retainedBase * Number(tax.rate)) / 100, precision);
      const runningTax =
        proportionalAmount(Math.abs(target), basis.quantity, cumulativeQty, precision) * (target < 0 ? -1 : 1);
      const remaining = round(
        runningTax - prior.reduce((sum, item) => sum + Number((matching(item) || {}).amount || 0), 0),
        precision
      );
      const shares = allocate(
        Math.abs(remaining),
        items.map((item) => item.quantity),
        precision
      );
      items.forEach((item, index) => {
        const detail = matching(item);
        if (detail) detail.amount = shares[index] * (remaining < 0 ? -1 : 1);
      });
    });
  });
  priced.items.forEach((item) => {
    (item.taxDetails || []).forEach((detail) => {
      const retained = detail.impact === 'deduct' ? Number(item.retentionAmount || 0) : 0;
      detail.dppAmount = round(
        (Math.max(0, item.amount - item.discountAmount - retained) * Number(detail.dppNumerator || 1)) /
          Number(detail.dppDenominator || 1),
        precision
      );
    });
    item.taxAmount = round(
      (item.taxDetails || []).reduce((sum, tax) => sum + tax.amount, 0),
      precision
    );
  });
  priced.subtotal = round(
    priced.items.reduce((sum, item) => sum + item.amount, 0),
    precision
  );
  priced.discountAmount = round(
    priced.items.reduce((sum, item) => sum + item.discountAmount, 0),
    precision
  );
  priced.retentionAmount = round(
    priced.items.reduce((sum, item) => sum + Number(item.retentionAmount || 0), 0),
    precision
  );
  priced.taxAmount = round(
    priced.items.reduce((sum, item) => sum + item.taxAmount, 0),
    precision
  );
  priced.total = round(priced.subtotal - priced.discountAmount + priced.taxAmount + priced.freightAmount, precision);
  const deducted = priced.items.reduce(
    (sum, item) =>
      sum + (item.taxDetails || []).filter((tax) => tax.impact === 'deduct').reduce((value, tax) => value - tax.amount, 0),
    0
  );
  priced.grossTotal = round(priced.total + deducted, precision);
  priced.finalAmount = round(priced.total - priced.retentionAmount - priced.withholdingAmount, precision);
  return priced;
};
module.exports = { reconcileBillTaxes };
