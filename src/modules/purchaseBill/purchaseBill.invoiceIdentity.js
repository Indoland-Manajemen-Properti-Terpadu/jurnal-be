const { BILL_TYPE, BILL_KIND } = require('./purchaseBill.constant');

const idOf = (value) => String(value && value._id ? value._id : value);

/** Keep separators meaningful while ignoring case and accidental whitespace in vendor invoice numbers. */
const normalizeInvoiceNumber = (value) =>
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();

/** Biaya deliberately allows recurring invoice/customer numbers on separate dates; retention has no invoice. */
const isVendorInvoice = (bill) => bill.type !== BILL_TYPE.EXPENSE && bill.kind !== BILL_KIND.RETENTION_RELEASE;

/** An unchanged legacy identity must not prevent an unrelated draft edit, even if old duplicates exist. */
const invoiceIdentityChanged = (previous, next) =>
  idOf(previous.site) !== idOf(next.site) ||
  idOf(previous.vendor) !== idOf(next.vendor) ||
  normalizeInvoiceNumber(previous.vendorInvoiceNumber) !== normalizeInvoiceNumber(next.vendorInvoiceNumber);

/** Match legacy values as well as new inputs, without requiring a backfill or a unique index on old data. */
const invoiceNumberPattern = (value) => {
  const escaped = normalizeInvoiceNumber(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // The invoice text is escaped above; only the whitespace matcher is dynamic.
  // eslint-disable-next-line security/detect-non-literal-regexp
  return new RegExp(`^\\s*${escaped.replace(/ /g, '\\s+')}\\s*$`, 'i');
};

module.exports = { normalizeInvoiceNumber, isVendorInvoice, invoiceIdentityChanged, invoiceNumberPattern };
