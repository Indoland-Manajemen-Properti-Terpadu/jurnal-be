/**
 * Pure helpers for payments that can exceed an invoice's remaining amount (no mongoose).
 */

const EPSILON = 0.01;

/**
 * Split a received amount into the part applied to the invoice and the excess.
 * An excess below EPSILON is float noise and treated as an exact payment.
 * @param {number} amount - total money received from the customer
 * @param {number} remaining - invoice remaining amount
 * @returns {{ applied: number, overpayment: number }}
 */
const splitPayment = (amount, remaining) => {
  const total = Number(amount) || 0;
  const due = Math.max(0, Number(remaining) || 0);
  const excess = total - due;
  if (excess < EPSILON) {
    return { applied: Math.min(total, due), overpayment: 0 };
  }
  return { applied: due, overpayment: Math.round(excess * 100) / 100 };
};

/**
 * Find the sale item a payment line refers to. `saleItem` (the sale item's own _id) wins; the product's
 * external code is the fallback for callers that only know the code (proapps). Products created outside
 * proapps have no external code, so the id is the only identity that always exists.
 * @param {Object} sale
 * @param {{ saleItem?: string, productExternalCode?: string }} ref
 * @returns {number} index in sale.items, -1 when not found
 */
const findSaleItemIndex = (sale, ref) => {
  if (ref.saleItem) {
    return sale.items.findIndex((item) => String(item._id || item.id) === String(ref.saleItem));
  }
  if (ref.productExternalCode) {
    return sale.items.findIndex((item) => item.product && item.product.external_code === ref.productExternalCode);
  }
  return -1;
};

/** Label for error messages: the identifier the caller sent. */
const itemLabel = (ref) => ref.saleItem || ref.productExternalCode || '?';

/**
 * Validate the manual allocation of a partial payment against each item's unpaid amount.
 * @param {Object} sale - sale with items[{ _id, quantity, unitPrice, paidAmount, product.external_code }]
 * @param {Array<{ saleItem?: string, productExternalCode?: string, amount: number }>} items
 * @returns {string|null} error message (Indonesian) or null when valid
 */
const validateItemAllocation = (sale, items) => {
  const indexes = items.map((reqItem) => findSaleItemIndex(sale, reqItem));

  // the same sale item may appear only once, however it was identified
  const duplicate = indexes.findIndex((idx, position) => idx !== -1 && indexes.indexOf(idx) !== position);
  if (duplicate !== -1) {
    return `Produk ${itemLabel(items[duplicate])} dialokasikan lebih dari satu kali`;
  }

  const messages = items.map((reqItem, position) => {
    const saleItem = sale.items[indexes[position]];
    // Missing items are reported by the caller; nothing to compare here
    if (!saleItem) return null;
    // Same basis as autoAllocatePartialPayment: the item's amount, falling back to quantity * unitPrice
    const itemTotal =
      saleItem.amount != null
        ? Number(saleItem.amount) || 0
        : (Number(saleItem.quantity) || 0) * (Number(saleItem.unitPrice) || 0);
    const unpaid = itemTotal - (Number(saleItem.paidAmount) || 0);
    if (reqItem.amount - unpaid > EPSILON) {
      return `Alokasi produk ${itemLabel(reqItem)} (${reqItem.amount}) melebihi sisa tagihan produk (${Math.max(
        0,
        unpaid
      )})`;
    }
    return null;
  });
  return messages.find(Boolean) || null;
};

// Payment priority of sale items for auto-allocated partial payments (late fee is paid last)
const PARTIAL_PAYMENT_ITEM_PRIORITY = ['electric_utility', 'water_utility', 'ipl_sc', 'ipl_sf'];

/** Position of an item in the payment priority; items outside the list come last. */
const getItemPriority = (item) => {
  const code = item.product && item.product.external_code;
  const index = PARTIAL_PAYMENT_ITEM_PRIORITY.indexOf(code);
  return index === -1 ? PARTIAL_PAYMENT_ITEM_PRIORITY.length : index;
};

/** Amount of a payment that was applied to the invoice (what the sale's paidAmount moved by). */
const appliedAmount = (payment) => (Number(payment.amount) || 0) - (Number(payment.overpaymentAmount) || 0);

module.exports = { getItemPriority, EPSILON, splitPayment, findSaleItemIndex, validateItemAllocation, appliedAmount };
