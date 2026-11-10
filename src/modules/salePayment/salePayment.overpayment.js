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
 * Validate the manual allocation of a partial payment against each item's unpaid amount.
 * @param {Object} sale - sale with items[{ quantity, unitPrice, paidAmount, product.external_code }]
 * @param {Array<{ productExternalCode: string, amount: number }>} items
 * @returns {string|null} error message (Indonesian) or null when valid
 */
const validateItemAllocation = (sale, items) => {
  const codes = items.map((i) => i.productExternalCode);
  const duplicate = codes.find((code, index) => codes.indexOf(code) !== index);
  if (duplicate) {
    return `Produk ${duplicate} dialokasikan lebih dari satu kali`;
  }

  const messages = items.map((reqItem) => {
    const saleItem = sale.items.find((item) => item.product && item.product.external_code === reqItem.productExternalCode);
    // Missing items are reported by the caller; nothing to compare here
    if (!saleItem) return null;
    // Same basis as autoAllocatePartialPayment: the item's amount, falling back to quantity * unitPrice
    const itemTotal =
      saleItem.amount != null
        ? Number(saleItem.amount) || 0
        : (Number(saleItem.quantity) || 0) * (Number(saleItem.unitPrice) || 0);
    const unpaid = itemTotal - (Number(saleItem.paidAmount) || 0);
    if (reqItem.amount - unpaid > EPSILON) {
      return `Alokasi produk ${reqItem.productExternalCode} (${reqItem.amount}) melebihi sisa tagihan produk (${Math.max(
        0,
        unpaid
      )})`;
    }
    return null;
  });
  return messages.find(Boolean) || null;
};

/** Amount of a payment that was applied to the invoice (what the sale's paidAmount moved by). */
const appliedAmount = (payment) => (Number(payment.amount) || 0) - (Number(payment.overpaymentAmount) || 0);

module.exports = { EPSILON, splitPayment, validateItemAllocation, appliedAmount };
