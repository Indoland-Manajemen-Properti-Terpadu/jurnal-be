/**
 * CBD keeps a bill-only advance line and a zero-value physical line for accounting and receipts.
 * These projections show the contracted goods once, without changing either source line or its ID.
 */
const { roundMoney } = require('../../utils/money');
const { SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');

const plain = (item) => (item && item.toJSON ? item.toJSON() : item);
const keyOf = (item) => (item && item.requestItem ? String(item.requestItem._id || item.requestItem) : null);
const isAdvance = (item) => item && item.schedule && item.schedule.kind === SCHEDULE_KIND.ADVANCE;

const cbdPairsOf = (order) => {
  if (!order || order.isService || !order.termSnapshot || order.termSnapshot.advanceType !== 'full') return new Map();
  const advances = new Map();
  (order.items || []).forEach((item) => {
    if (isAdvance(item) && keyOf(item)) advances.set(keyOf(item), plain(item));
  });
  const pairs = new Map();
  (order.items || []).forEach((item) => {
    const key = keyOf(item);
    if (key && !item.billOnly && !isAdvance(item) && advances.has(key)) {
      pairs.set(key, { advance: advances.get(key), physical: plain(item) });
    }
  });
  return pairs;
};

const displayOfPair = ({ advance, physical }, precision) => {
  const quantity = Number(physical.quantity) || 0;
  const gross = Number(advance.quantity) * Number(advance.unitPrice) + quantity * Number(physical.unitPrice);
  return {
    description: physical.description,
    product: physical.product,
    specification: physical.specification,
    quantity,
    unit: physical.unit,
    unitPrice: quantity > 0 ? roundMoney(gross / quantity, precision) : 0,
    amount: roundMoney(Number(advance.amount || 0) + Number(physical.amount || 0), precision),
    physicalItemId: String(physical.id || physical._id),
    billingItemId: String(advance.id || advance._id),
    billingQuantity: Number(advance.quantity),
  };
};

/** One commercial row per CBD good. Other payment terms retain their existing rows. */
const commercialItemsOf = (order, precision) => {
  const pairs = cbdPairsOf(order);
  return (order.items || []).reduce((rows, item) => {
    const obj = plain(item);
    const pair = pairs.get(keyOf(obj));
    if (pair && isAdvance(obj)) return rows;
    if (pair) {
      const display = displayOfPair(pair, precision);
      rows.push({
        ...obj,
        ...display,
        billedQty:
          display.billingQuantity > 0
            ? roundMoney((pair.advance.billedQty / display.billingQuantity) * display.quantity, 4)
            : 0,
      });
    } else {
      rows.push(obj);
    }
    return rows;
  }, []);
};

/** Presentation for an advance billing source; source IDs and billable quantity remain unchanged. */
const cbdBillDisplayOf = (order, advanceItem, precision) => {
  const pair = cbdPairsOf(order).get(keyOf(advanceItem));
  if (!pair || String(pair.advance.id || pair.advance._id) !== String(advanceItem.id || advanceItem._id)) return null;
  return displayOfPair(pair, precision);
};

module.exports = { commercialItemsOf, cbdBillDisplayOf };
