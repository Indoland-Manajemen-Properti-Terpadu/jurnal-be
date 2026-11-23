/**
 * What a bill must have before it is verified (pure, no mongoose, unit tested). Saving a draft may leave all of it
 * empty; verifying posts the journal, so the vendor's papers must be on the bill:
 *   - the number printed on the vendor's invoice and the invoice file;
 *   - the total printed on the vendor's invoice, for a bill made from receipts (it is matched against the worked out total);
 *   - the tax invoice (faktur pajak) file, when the bill has VAT.
 */
const { ATTACHMENT_KIND, BILL_SOURCE } = require('./purchaseBill.constant');

/** Whether the bill holds an active file of this kind. */
const hasAttachmentOfKind = (bill, kind) => (bill.attachmentKinds || []).some((entry) => entry.kind === kind);

/**
 * @param {Object} bill - `vendorInvoiceNumber`, `vendorInvoiceTotal`, `source`, `taxAmount`, `attachmentKinds`
 * @returns {Array<{field: string, message: string}>} one entry per missing item, empty when the bill is complete
 */
const verificationErrors = (bill) => {
  const errors = [];
  if (!(bill.vendorInvoiceNumber || '').trim()) {
    errors.push({ field: 'vendorInvoiceNumber', message: 'Isi no. invoice vendor' });
  }
  if (!hasAttachmentOfKind(bill, ATTACHMENT_KIND.VENDOR_INVOICE)) {
    errors.push({ field: 'vendorInvoiceFile', message: 'Unggah berkas invoice vendor' });
  }
  if (bill.source === BILL_SOURCE.RECEIPT && (bill.vendorInvoiceTotal === null || bill.vendorInvoiceTotal === undefined)) {
    errors.push({ field: 'vendorInvoiceTotal', message: 'Isi total faktur vendor' });
  }
  if (bill.taxAmount > 0 && !hasAttachmentOfKind(bill, ATTACHMENT_KIND.TAX_INVOICE)) {
    errors.push({ field: 'taxInvoiceFile', message: 'Unggah berkas faktur pajak karena faktur ini ada PPN' });
  }
  return errors;
};

module.exports = { verificationErrors };
