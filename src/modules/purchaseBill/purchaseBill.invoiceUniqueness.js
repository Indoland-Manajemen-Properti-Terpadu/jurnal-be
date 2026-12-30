const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { PurchaseBill } = require('./purchaseBill.model');
const { PurchaseBillInvoiceLock } = require('./purchaseBill.invoiceLock.model');
const { BILL_STATUS, BILL_TYPE, BILL_KIND } = require('./purchaseBill.constant');
const { normalizeInvoiceNumber, isVendorInvoice, invoiceNumberPattern } = require('./purchaseBill.invoiceIdentity');

const idOf = (value) => (value && value._id ? value._id : value);

/**
 * Reject an active vendor invoice identity within the caller's transaction, including legacy documents.
 * Write the identity cursor before reading: competing creates/edits/verifications cannot both pass the check.
 * No historical documents are changed and no unique index needs to be built over existing duplicates.
 */
const assertUniqueVendorInvoice = async (bill, session) => {
  const normalized = normalizeInvoiceNumber(bill.vendorInvoiceNumber);
  if (!normalized || !isVendorInvoice(bill)) return;

  try {
    await PurchaseBillInvoiceLock.updateOne(
      { _id: JSON.stringify([String(idOf(bill.site)), String(idOf(bill.vendor)), normalized]) },
      { $inc: { revision: 1 } },
      { upsert: true, session }
    );
  } catch (error) {
    // First use of a cursor can race on its built-in _id index; later races produce a write conflict.
    if (error.code !== 11000 && error.code !== 112) throw error;
    const message = 'Invoice vendor yang sama sedang diproses. Muat ulang faktur lalu coba lagi';
    throw new ApiError(httpStatus.CONFLICT, message, [
      { field: 'vendorInvoiceNumber', code: 'VENDOR_INVOICE_CONFLICT', message },
    ]);
  }

  const duplicate = await PurchaseBill.findOne({
    site: idOf(bill.site),
    vendor: idOf(bill.vendor),
    type: { $ne: BILL_TYPE.EXPENSE },
    kind: { $ne: BILL_KIND.RETENTION_RELEASE },
    vendorInvoiceNumber: invoiceNumberPattern(normalized),
    deleted: false,
    status: { $ne: BILL_STATUS.VOID },
    ...(bill._id ? { _id: { $ne: bill._id } } : {}),
  })
    .select('transactionNumber')
    .setOptions({ autopopulate: false })
    .session(session);
  if (duplicate) {
    const message = `No. invoice vendor "${String(bill.vendorInvoiceNumber).trim()}" sudah digunakan pada faktur ${
      duplicate.transactionNumber
    } untuk vendor ini`;
    throw new ApiError(httpStatus.CONFLICT, message, [
      { field: 'vendorInvoiceNumber', code: 'DUPLICATE_VENDOR_INVOICE', message },
    ]);
  }
};

module.exports = { assertUniqueVendorInvoice };
