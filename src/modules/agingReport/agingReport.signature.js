const crypto = require('crypto');
const { idOf } = require('./agingReport.calc');

/** What the ledger calculation reads from an invoice, bill or expense. */
const SIGNATURE_FIELDS = [
  'status',
  'kind',
  'transactionNumber',
  'customerRefNumber',
  'vendorInvoiceNumber',
  'referenceNumber',
  'customer',
  'vendor',
  'contact',
  'transactionDate',
  'dueDate',
  'journalTransaction',
  'items.journalTransaction',
  'items.accountReceivable',
  'payableAccount',
  'finalAmount',
  'netAmount',
  'initialPaidAmount',
  'returnedAmount',
  'creditApplications',
  'tags',
  'deleted',
  'deletedAt',
  'voided',
  'voidedAt',
];

/**
 * Fingerprint of a document for a past report date. A payment made today changes the paid amount and the status of
 * an old invoice but not its past position, so those are left out; whether it is a draft or void does matter.
 * @param {Object} doc raw document
 * @returns {string}
 */
const signatureOf = (doc) => {
  const value = (field) => {
    if (field === 'status') return ['DRAFT', 'VOID'].includes(doc.status) ? doc.status : '';
    const [parent, child] = field.split('.');
    if (child) return (doc[parent] || []).map((item) => idOf(item[child]));
    return doc[parent] ?? null;
  };
  return crypto
    .createHash('sha1')
    .update(JSON.stringify(SIGNATURE_FIELDS.map(value)))
    .digest('base64');
};

const known = new WeakMap();

/** `signatureOf` for the rows of agingReport.source: they stay the same object until the document changes. */
const signatureOfRow = (row) => {
  if (!known.has(row)) known.set(row, signatureOf(row));
  return known.get(row);
};

module.exports = { SIGNATURE_FIELDS, signatureOf, signatureOfRow };
