/** Pure parts of "Tagihan Rutin Massal": one draft invoice per customer for the same charge and period (no mongoose). */

const MAX_CUSTOMERS = 200;

/** Description of the invoice line; also what tells a customer was already billed for the period. */
const lineDescription = (productName, period) => {
  const p = String(period || '').trim();
  return p ? `${productName} - ${p}` : productName;
};

/**
 * Key of "this charge for this period", kept on the invoice to tell a customer was billed already. The period is
 * compared as written without case or extra spaces, and a month written `MM/YYYY` or `MM-YYYY` is the same as `YYYY-MM`.
 * @returns {string|null} null without a period (nothing to tell apart)
 */
const recurringKey = (productId, period) => {
  const text = String(period || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (!text) return null;
  const month = text.match(/^(\d{1,2})[/-](\d{4})$/);
  const normal = month ? `${month[2]}-${month[1].padStart(2, '0')}` : text;
  return `${productId}|${normal}`;
};

/**
 * The invoice body for one customer, as `createSale` takes it.
 * @param {{productId: string, productName: string, tax?: string|null, period?: string, unitPrice: number,
 *   transactionDate: Date|string, dueDate: Date|string}} batch
 * @param {{id: string, emails?: string[]}} customer
 * @param {string} site
 */
const buildRecurringSale = (batch, customer, site) => {
  const item = {
    product: batch.productId,
    description: lineDescription(batch.productName, batch.period),
    quantity: 1,
    unitPrice: batch.unitPrice,
  };
  if (batch.tax) item.tax = batch.tax;
  return {
    site,
    customer: customer.id,
    emails: customer.emails || [],
    transactionDate: batch.transactionDate,
    dueDate: batch.dueDate,
    status: 'DRAFT',
    recurringKey: recurringKey(batch.productId, batch.period),
    items: [item],
  };
};

/** @param {Array<{status: 'created'|'skipped'|'failed'}>} results */
const summarizeBatch = (results) =>
  results.reduce((sum, r) => ({ ...sum, [r.status]: sum[r.status] + 1 }), { created: 0, skipped: 0, failed: 0 });

module.exports = { MAX_CUSTOMERS, recurringKey, lineDescription, buildRecurringSale, summarizeBatch };
