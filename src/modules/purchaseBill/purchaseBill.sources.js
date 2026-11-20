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
    }
    if (qty(line.quantity) > qty(line.open)) {
      errors.push(`${label}: jumlah melebihi sisa yang belum difaktur (sisa ${qty(line.open)})`);
    }
  });
  return errors;
};

module.exports = { checkBillLines };
