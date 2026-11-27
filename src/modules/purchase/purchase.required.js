/**
 * What each purchase form must hold before its document moves on (pure, no mongoose, unit tested). The rules follow
 * the prototype's forms. A draft may be saved incomplete; the step that moves it on (submit, receive, approve, issue,
 * pay) checks these and answers 400 with one `{ field, message }` per missing item (see `assertComplete`), so the
 * screen can mark each field. Files are uploaded after the document is saved, so they are checked at the next step.
 */
const moment = require('moment-timezone');

const APP_TIMEZONE = 'Asia/Jakarta';

const idOf = (value) => String((value && (value._id || value.id)) || value);
const blank = (value) => !String(value ?? '').trim();
const dayOf = (value) => moment.tz(value, APP_TIMEZONE).format('YYYY-MM-DD');
const hasFiles = (doc) => (doc && doc.attachments ? doc.attachments.length : 0) > 0;

/** Whether a date falls after today (in Jakarta). */
const isAfterToday = (date, now = new Date()) => !!date && dayOf(date) > dayOf(now);

/** Whether `date` is a day before `other` (in Jakarta). */
const isDayBefore = (date, other) => !!date && !!other && dayOf(date) < dayOf(other);

/**
 * FPPBJ, when it is submitted: the needed-by date (not before the request date), a request date that is not in the
 * future, and an IOM date that is not after the request date. Department, purpose, items and delivery warehouse are
 * checked by the service.
 * @param {{transactionDate: Date, requiredDate?: Date, iom?: {date?: Date}}} doc
 */
const requestSubmitErrors = (doc, now = new Date()) => {
  const errors = [];
  if (isAfterToday(doc.transactionDate, now)) {
    errors.push({ field: 'transactionDate', message: 'Tanggal permintaan tidak boleh setelah hari ini' });
  }
  if (!doc.requiredDate) {
    errors.push({ field: 'requiredDate', message: 'Isi tanggal dibutuhkan' });
  } else if (isDayBefore(doc.requiredDate, doc.transactionDate)) {
    errors.push({ field: 'requiredDate', message: 'Tanggal dibutuhkan tidak boleh sebelum tanggal permintaan' });
  }
  const iomDate = doc.iom && doc.iom.date;
  if (iomDate && isDayBefore(doc.transactionDate, iomDate)) {
    errors.push({ field: 'iom.date', message: 'Tanggal IOM tidak boleh setelah tanggal permintaan' });
  }
  return errors;
};

/**
 * Every quotation of a procurement, when it is submitted for approval: its number, validity date, lead time,
 * payment term and file, and a price above 0 with the offered specification for every requested item.
 * @param {Array<{_id}>} items - the request items
 * @param {Array<Object>} quotes - `procurement.quotes`
 * @param {(vendorId: string) => string} [nameOf] - vendor name for the messages
 */
const quoteSubmitErrors = (items, quotes, nameOf = () => '') => {
  const errors = [];
  (quotes || []).forEach((quote, index) => {
    const name = nameOf(idOf(quote.vendor)) || `${index + 1}`;
    const add = (field, message) =>
      errors.push({ field: `quotes[${index}].${field}`, message: `Penawaran ${name}: ${message}` });
    if (blank(quote.quotationNumber)) add('quotationNumber', 'isi no. penawaran');
    if (!quote.validUntil) add('validUntil', 'isi masa berlaku');
    if (quote.leadDays === null || quote.leadDays === undefined) add('leadDays', 'isi estimasi hari');
    if (!quote.paymentTerm) add('paymentTerm', 'pilih syarat pembayaran');
    if (!hasFiles(quote)) add('attachments', 'unggah berkas penawaran');
    const lineOf = new Map((quote.lines || []).map((l) => [idOf(l.requestItem), l]));
    const lines = (items || []).map((item) => lineOf.get(idOf(item._id || item.id)));
    if (lines.some((l) => !l || !(Number(l.unitPrice) > 0))) add('lines.unitPrice', 'isi harga untuk semua item');
    if (lines.some((l) => !l || blank(l.specification))) {
      add('lines.specification', 'isi spesifikasi yang ditawarkan untuk semua item');
    }
  });
  return errors;
};

/**
 * FPB / BAPP, when it is recorded: the delivery note (or BAPP) number, a date that is not in the future and, for a
 * BAPP, the signed BAPP file (a FPB needs no file).
 * @param {{isService: boolean, deliveryNote?: string, transactionDate: Date, fileCount?: number}} data
 */
const receiptErrors = ({ isService, deliveryNote, transactionDate, fileCount = 0 }, now = new Date()) => {
  const errors = [];
  if (blank(deliveryNote)) {
    errors.push({ field: 'deliveryNote', message: isService ? 'Isi no. BAPP' : 'Isi no. surat jalan' });
  }
  if (isService && !(fileCount > 0)) errors.push({ field: 'attachments', message: 'Unggah BAPP bertanda tangan' });
  if (isAfterToday(transactionDate, now)) {
    errors.push({
      field: 'transactionDate',
      message: `Tanggal ${isService ? 'BAPP' : 'terima'} tidak boleh setelah hari ini`,
    });
  }
  return errors;
};

/** BAPP, before it is approved: the signed BAPP file. */
const serviceAcceptanceApprovalErrors = (receipt) =>
  hasFiles(receipt) ? [] : [{ field: 'attachments', message: 'Unggah BAPP bertanda tangan' }];

/** Bill, when it is verified: a bill date that is not in the future (the papers are in `verificationErrors`). */
const billDateErrors = (bill, now = new Date()) =>
  isAfterToday(bill.transactionDate, now)
    ? [{ field: 'transactionDate', message: 'Tanggal faktur tidak boleh setelah hari ini' }]
    : [];

/** Payment request, when it is submitted: a down payment needs the vendor's proforma invoice file. */
const paymentRequestSubmitErrors = (request, { isAdvance }) =>
  isAdvance && !hasFiles(request) ? [{ field: 'attachments', message: 'Unggah invoice proforma vendor' }] : [];

/** Bank details needed before a payment request enters approval. */
const vendorBankErrors = (vendor) =>
  ((vendor && vendor.bankAccounts) || []).some((b) => !blank(b.accountNumber))
    ? []
    : [{ field: 'vendor.bankAccounts', message: 'Isi rekening bank vendor di data kontak' }];

/**
 * Payment voucher, when it is issued: a date that is not in the future, and the vendor's bank account (the cashier
 * transfers to it).
 * @param {{transactionDate: Date}} data
 * @param {{bankAccounts?: Array<{accountNumber?: string}>}} vendor
 */
const voucherIssueErrors = (data, vendor, now = new Date()) => {
  const errors = [];
  if (isAfterToday(data.transactionDate, now)) {
    errors.push({ field: 'transactionDate', message: 'Tanggal PV tidak boleh setelah hari ini' });
  }
  errors.push(...vendorBankErrors(vendor));
  return errors;
};

/**
 * Payment voucher, when it is paid: the transfer reference, the proof of transfer, and a payment date that is not in
 * the future nor before the voucher date.
 * @param {{referenceNumber?: string, attachments?: Array, transactionDate: Date}} voucher - the voucher as issued
 * @param {{referenceNumber?: string, paidAt?: Date}} data - the payment
 */
const voucherPayErrors = (voucher, data, now = new Date()) => {
  const errors = [];
  if (blank(data.referenceNumber || voucher.referenceNumber)) {
    errors.push({ field: 'referenceNumber', message: 'Isi no. referensi transfer' });
  }
  if (!hasFiles(voucher)) errors.push({ field: 'attachments', message: 'Unggah bukti transfer' });
  const paidAt = data.paidAt || voucher.transactionDate;
  if (isAfterToday(paidAt, now)) {
    errors.push({ field: 'paidAt', message: 'Tanggal bayar tidak boleh setelah hari ini' });
  } else if (isDayBefore(paidAt, voucher.transactionDate)) {
    errors.push({ field: 'paidAt', message: 'Tanggal bayar tidak boleh sebelum tanggal PV' });
  }
  return errors;
};

module.exports = {
  isAfterToday,
  isDayBefore,
  requestSubmitErrors,
  quoteSubmitErrors,
  receiptErrors,
  serviceAcceptanceApprovalErrors,
  billDateErrors,
  paymentRequestSubmitErrors,
  vendorBankErrors,
  voucherIssueErrors,
  voucherPayErrors,
};
