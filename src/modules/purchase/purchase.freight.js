const { allocate } = require('./purchase.calc');
const { round } = require('../../utils/math');
const { advancePercentOf } = require('../paymentTerm/paymentTerm.schedule');

/** Quotation shippingAmount is the input tariff; the PO freightAmount is the contracted total. */
const quotationFreight = (quote, precision = 2) => {
  const term = quote.termSnapshot || {};
  const planned = advancePercentOf(term) === 100 ? 1 : term.installments || term.periods || 1;
  const stops = advancePercentOf(term) === 100 ? 1 : Math.max(1, Number(quote.shippingStops) || planned);
  const tariff = Number(quote.shippingAmount) || 0;
  const mode = tariff > 0 && stops > 1 ? quote.shippingMode || 'once' : 'once';
  return { mode, stops, tariff, total: round(tariff * (mode === 'perTerm' ? stops : 1), precision) };
};
/** Active draft invoices reserve freight too; voids release their reservation. */
const invoiceFreight = (order, lines, bills, precision = 2) => {
  const id = (value) => String((value && (value._id || value.id)) || value || '');
  const related = bills.filter(
    (bill) => bill.status !== 'VOID' && (bill.purchaseOrders || []).some((po) => id(po) === id(order))
  );
  if (related.some((bill) => bill.freightSeparate !== true)) return 0;
  const physical = (order.items || []).filter((item) => !item.billOnly);
  const picked = lines.filter((line) => id(line.purchaseOrder) === id(order));
  if (!picked.some((line) => physical.some((item) => id(item) === id(line.purchaseOrderItem)))) return 0;
  const billed = related.reduce(
    (sum, bill) =>
      sum +
      (bill.shipping || [])
        .filter((ship) => id(ship.poId) === id(order))
        .reduce((value, ship) => value + Number(ship.amount || 0), 0),
    0
  );
  const remaining = Math.max(0, round((order.freightAmount || 0) - billed, precision));
  const closes = physical.every(
    (item) =>
      Number(item.billedQty || 0) +
        picked
          .filter((line) => id(line.purchaseOrderItem) === id(item))
          .reduce((sum, line) => sum + Number(line.quantity), 0) >=
      Number(item.quantity)
  );
  return closes || order.shippingMode === 'once'
    ? remaining
    : Math.min(remaining, round((order.freightAmount || 0) / (order.shippingStops || 1), precision));
};
/** Freight allocation is independent of the item quantities on this invoice. */
const freightShares = (order, amount, precision = 2) => {
  const items = order.items.filter((item) => !item.billOnly && item.kind !== 'SERVICE');
  if (!items.length) return amount > 0 ? [{ item: null, amount }] : [];
  const shares = allocate(
    amount,
    items.map(
      (item) =>
        Number(item.amount || 0) -
        Number(item.discountAmount || 0) +
        (order.items || [])
          .filter((advance) => advance.billOnly && String(advance.requestItem) === String(item.requestItem))
          .reduce((sum, advance) => sum + Number(advance.amount || 0) - Number(advance.discountAmount || 0), 0)
    ),
    precision
  );
  return items.map((item, index) => ({ item, amount: shares[index] })).filter((share) => share.amount > 0);
};
module.exports = { quotationFreight, invoiceFreight, freightShares };
