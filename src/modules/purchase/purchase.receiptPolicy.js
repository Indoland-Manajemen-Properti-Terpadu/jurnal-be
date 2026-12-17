const { BILLING_SPLIT, DUE_BASIS } = require('../paymentTerm/paymentTerm.constant');
const { isGoodsCompatibleTerm } = require('../paymentTerm/paymentTerm.rules');

/** Validate current product stock flags as well as quotation terms; never trust a client stock flag. */
const receiptPolicyErrors = (items, quote, products = []) => {
  const goods = items.filter((item) => item.kind !== 'SERVICE');
  const mixed = goods.length > 0 && goods.length < items.length;
  const term = quote.termSnapshot || {};
  const errors = [];
  const split = [BILLING_SPLIT.MILESTONE, BILLING_SPLIT.RECURRING].includes(term.billingSplit);
  if (goods.length && !isGoodsCompatibleTerm(term)) errors.push('Termin barang bertahap harus tanpa DP dan retensi');
  if (goods.length && split) {
    const quantity = goods.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    const count = term.billingSplit === BILLING_SPLIT.MILESTONE ? term.installments : term.periods;
    if (quantity < 2 || !Number.isInteger(count) || count < 2 || count > Math.min(Math.floor(quantity), 24)) {
      errors.push('Jumlah tahap barang harus 2 sampai total kuantitas barang, maksimum 24');
    }
  }
  const stops = term.advanceType === 'full' ? 1 : term.installments || term.periods || 1;
  if (quote.shippingStops !== undefined && quote.shippingStops !== stops)
    errors.push('Jumlah tagihan ongkir harus mengikuti tahap atau periode termin');
  if (quote.withReceipt === false) {
    if (mixed) errors.push('Permintaan campuran wajib memakai FPB untuk barang dan BAPP untuk jasa');
    if (products.some((product) => product.inventoryInfo && product.inventoryInfo.isTracked))
      errors.push('Barang stok wajib diterima melalui FPB');
    if (term.hasRetention || term.billingSplit === BILLING_SPLIT.MILESTONE || (goods.length && split))
      errors.push('Termin ini membutuhkan FPB/BAPP');
  }
  return errors;
};
const directTerm = (snapshot, withReceipt) =>
  snapshot && withReceipt === false ? { ...snapshot, dueBasis: DUE_BASIS.VENDOR_INVOICE_DATE } : snapshot;
/** Separate freight and cumulative tax reservations need an explicit repricing allowance once invoicing starts. */
const priceChangePolicyError = (order) => {
  if (!order.freightSeparate) return null;
  const scheduled = (order.items || []).some(
    (item) => item.billOnly || (item.schedule && item.schedule.retentionAmount > 0)
  );
  const used = (order.items || []).some((item) => item.billedQty > 0 || item.receivedQty > 0 || item.pendingQty > 0);
  return scheduled && used
    ? 'Perubahan harga lintas DP/retensi yang sudah diterima atau difaktur memerlukan basis revisi DP/retensi yang disetujui'
    : null;
};
module.exports = { receiptPolicyErrors, directTerm, priceChangePolicyError };
