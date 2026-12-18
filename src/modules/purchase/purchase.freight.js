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
const key = (value) => String((value && (value._id || value.id)) || value || '');
/**
 * One allowance per physical receipt, independent of invoice count. Receipts and prior allocations
 * (including voids) provide a stable identity. Active drafts reserve both quantity and freight.
 * All values used here are server-priced, net before tax; freight never changes the tax basis.
 */
const receiptInvoiceFreight = (order, lines, bills, receipts, precision = 2) => {
  const related = bills.filter((bill) => (bill.purchaseOrders || []).some((po) => key(po) === key(order)));
  const active = related.filter((bill) => bill.status !== 'VOID');
  if (active.some((bill) => bill.freightSeparate !== true)) return [];
  const rows = active.flatMap((bill) => bill.shipping || []).filter((row) => key(row.poId) === key(order));
  const remaining = Math.max(
    0,
    round(Number(order.freightAmount || 0) - rows.reduce((sum, row) => sum + row.amount, 0), precision)
  );
  if (!remaining) return [];
  const physical = (order.items || []).filter((item) => !item.billOnly);
  const picked = lines.filter(
    (line) => key(line.purchaseOrder) === key(order) && physical.some((item) => key(item) === key(line.purchaseOrderItem))
  );
  if (!picked.length) return [];
  const closes = physical.every(
    (item) =>
      Number(item.billedQty || 0) +
        picked
          .filter((line) => key(line.purchaseOrderItem) === key(item))
          .reduce((sum, line) => sum + Number(line.quantity), 0) >=
      Number(item.quantity)
  );
  if (order.shippingMode === 'once' || closes)
    return [{ poId: order._id, receiptId: picked[0].goodsReceipt || null, amount: remaining }];
  if (physical.every((item) => item.kind === 'SERVICE'))
    return [{ poId: order._id, amount: invoiceFreight(order, lines, bills, precision) }].filter((row) => row.amount > 0);
  const sources = receipts
    .filter((receipt) => key(receipt.purchaseOrder) === key(order) && receipt.kind !== 'SERVICE' && receipt.postedAt)
    .sort((a, b) => String(a._id).localeCompare(String(b._id)));
  const ids = [...new Set(picked.map((line) => key(line.goodsReceipt)).filter(Boolean))];
  // Direct SPK has no physical FPB. Preserve its existing order-based reservation semantics.
  if (!ids.length)
    return [{ poId: order._id, amount: invoiceFreight(order, lines, bills, precision) }].filter((row) => row.amount > 0);
  let available = remaining;
  return ids
    .map((id) => {
      const receipt = sources.find((source) => key(source) === id);
      if (!receipt) return null;
      const previous = related
        .flatMap((bill) => bill.shipping || [])
        .find((row) => key(row.poId) === key(order) && key(row.receiptId) === id && row.allowanceAmount !== undefined);
      const ordinal = receipt.freightOrdinal || sources.findIndex((source) => key(source) === id) + 1;
      const stops = Number(order.shippingStops) || 1;
      let allowance = 0;
      if (previous) allowance = previous.allowanceAmount;
      else if (receipt.freightAllowance !== undefined) allowance = receipt.freightAllowance;
      else if (ordinal <= stops) allowance = round(Number(order.freightAmount || 0) / stops, precision);
      const used = rows.filter((row) => key(row.receiptId) === id).reduce((sum, row) => sum + row.amount, 0);
      const left = Math.max(0, round(allowance - used, precision));
      const own = picked.filter((line) => key(line.goodsReceipt) === id);
      const goods = receipt.items.filter((line) => {
        const item = physical.find((poItem) => key(poItem) === key(line.purchaseOrderItem));
        return item && item.kind !== 'SERVICE';
      });
      const finished = goods.every(
        (item) =>
          Number(item.billedQty || 0) +
            own
              .filter((line) => key(line.goodsReceiptItem) === key(item))
              .reduce((sum, line) => sum + Number(line.quantity), 0) >=
          Number(item.receivedQty)
      );
      const baseAmount = own.reduce((sum, line) => sum + Number(line.amount || 0) - Number(line.discountAmount || 0), 0);
      const openBase = goods.reduce((sum, line) => {
        const item = physical.find((poItem) => key(poItem) === key(line.purchaseOrderItem));
        const basis = item.billingBasis || item;
        return (
          sum +
          ((Number(basis.amount || 0) - Number(basis.discountAmount || 0)) *
            Math.max(0, Number(line.receivedQty) - Number(line.billedQty || 0))) /
            Number(basis.quantity)
        );
      }, 0);
      let share = 0;
      if (finished) share = left;
      else if (openBase > 0) share = round((left * baseAmount) / openBase, precision);
      const amount = Math.min(available, left, share);
      available = round(available - amount, precision);
      return {
        poId: order._id,
        receiptId: receipt._id,
        allowanceAmount: allowance,
        baseAmount: round(baseAmount, precision),
        amount,
      };
    })
    .filter((row) => row && row.amount > 0);
};
module.exports = { quotationFreight, invoiceFreight, freightShares, receiptInvoiceFreight };
