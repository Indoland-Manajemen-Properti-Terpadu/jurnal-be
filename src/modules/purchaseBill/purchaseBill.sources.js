/**
 * Pure rules of what one bill may hold (no mongoose, unit tested). A bill is for one vendor, and receipts or
 * orders billed together must share the payment term (the first one picked fixes it):
 *   - RECEIPT lines come from posted FPB/BAPP lines, at most what was received and not billed yet; the order's
 *     bill-only lines (shipping, down payment line) of the same orders may be added;
 *   - ORDER lines come from orders that are not received with a FPB/BAPP (or from bill-only lines), at most what
 *     was ordered and not billed yet;
 *   - MANUAL lines have no order and need a product or an account.
 */
const { BILL_SOURCE } = require('./purchaseBill.constant');
const { ADVANCE_TYPE, DUE_BASIS, DUE_BASIS_LABEL } = require('../paymentTerm/paymentTerm.constant');
const { dueDateFor } = require('../paymentTerm/paymentTerm.schedule');
const { round } = require('../../utils/math');

const QTY_PRECISION = 4;
const qty = (value) => round(value || 0, QTY_PRECISION);

/**
 * @param {string} source - BILL_SOURCE
 * @param {Array<Object>} lines - one per bill line:
 *   `{ label, vendor, termKey, fromReceipt, fromOrder, billOnly, withReceipt, open, quantity, product, account }`
 *   where `open` is what the receipt or order line still has to bill
 * @returns {string[]} what is wrong, empty when the bill can be made
 */
const checkBillLines = (source, lines) => {
  const errors = [];
  if (!Object.values(BILL_SOURCE).includes(source)) return ['Sumber faktur tidak valid'];
  if (!lines || lines.length === 0) return ['Faktur harus memiliki minimal satu baris'];

  const vendors = new Set(lines.map((l) => l.vendor && String(l.vendor)).filter(Boolean));
  if (vendors.size > 1) errors.push('Satu faktur hanya untuk satu vendor');

  if (source !== BILL_SOURCE.MANUAL) {
    const first = lines.find((l) => l.termKey !== undefined);
    if (first && lines.some((l) => l.termKey !== undefined && l.termKey !== first.termKey)) {
      errors.push('Dokumen yang digabung dalam satu faktur harus punya termin pembayaran yang sama');
    }
  }

  lines.forEach((line) => {
    const label = line.label || 'Baris';
    if (!(qty(line.quantity) > 0)) errors.push(`${label}: jumlah harus lebih dari 0`);
    if (source === BILL_SOURCE.MANUAL) {
      if (line.fromReceipt || line.fromOrder) errors.push(`${label}: faktur tanpa penerimaan tidak memakai PO/FPB`);
      if (!line.product && !line.account) errors.push(`${label}: pilih produk atau akun`);
      if (!(Number(line.unitPrice) > 0)) errors.push(`${label}: isi harga lebih dari 0`);
      return;
    }
    if (source === BILL_SOURCE.RECEIPT && !line.fromReceipt && !(line.fromOrder && line.billOnly)) {
      errors.push(`${label}: faktur dari penerimaan hanya berisi baris FPB/BAPP (dan biaya tambahan PO-nya)`);
      return;
    }
    if (source === BILL_SOURCE.ORDER) {
      if (line.fromReceipt) {
        errors.push(`${label}: faktur dari PO/SPK tidak memakai FPB/BAPP`);
        return;
      }
      if (!line.fromOrder) {
        errors.push(`${label}: pilih baris PO/SPK`);
        return;
      }
      if (line.withReceipt !== false && !line.billOnly) {
        errors.push(`${label}: PO/SPK ini memakai FPB/BAPP, catat fakturnya dari penerimaan`);
        return;
      }
      if (line.waitingAdvance && !line.isAdvance) {
        errors.push(`${label}: faktur DP harus dibayar sebelum termin PO/SPK ditagih`);
        return;
      }
    }
    if (qty(line.quantity) > qty(line.open)) {
      errors.push(`${label}: jumlah melebihi sisa yang belum difaktur (sisa ${qty(line.open)})`);
    }
  });
  return errors;
};

/**
 * The payment term of a billing source as separate fields, and the due date when it is known already.
 * The due date is known only when the term counts from the receipt date and the source is a receipt; when it
 * counts from the vendor's invoice date (or the source is an order without receipt) it is `null` and the frontend
 * works it out from the invoice date: invoice date + `dueDays` (0 when `hasDueTerm` is false). A bill of several
 * receipts counts from the latest receipt date. A source without term gives `term: null`: the bill then uses the
 * vendor's days.
 * @param {Object|null} snapshot - `termSnapshot` of the order
 * @param {{receiptDate?: Date, description?: string}} [options]
 * @returns {{term: Object|null, dueDate: Date|null}}
 */
const sourceTermOf = (snapshot, { receiptDate = null, description = '' } = {}) => {
  if (!snapshot) return { term: null, dueDate: null };
  const hasDueTerm = snapshot.hasDueTerm !== false;
  const dueDays = hasDueTerm ? Number(snapshot.dueDays) || 0 : 0;
  const basisLabel = DUE_BASIS_LABEL[snapshot.dueBasis] || DUE_BASIS_LABEL[DUE_BASIS.VENDOR_INVOICE_DATE];
  let dueText = dueDays > 0 ? `jatuh tempo ${dueDays} hari sejak ${basisLabel}` : `jatuh tempo saat ${basisLabel}`;
  if (snapshot.advanceType === ADVANCE_TYPE.FULL) dueText = 'dibayar di muka';
  const term = {
    paymentTerm: snapshot.paymentTerm ? String(snapshot.paymentTerm) : null,
    name: snapshot.name || '',
    description: description || '',
    advanceType: snapshot.advanceType,
    billingSplit: snapshot.billingSplit,
    hasDueTerm,
    dueDays,
    dueBasis: snapshot.dueBasis,
    dueBasisLabel: basisLabel,
    dueText,
  };
  const dueDate =
    snapshot.dueBasis === DUE_BASIS.RECEIPT_DATE && receiptDate
      ? dueDateFor(snapshot, { invoiceDate: receiptDate, receiptDate })
      : null;
  return { term, dueDate };
};

module.exports = { checkBillLines, sourceTermOf };
