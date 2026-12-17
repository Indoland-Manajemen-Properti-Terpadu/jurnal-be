const { round } = require('../../utils/math');
const { proportionalAmount } = require('../purchase/purchase.calc');

/**
 * Amounts of a purchase return against a bill. Pure function (no database).
 *
 * The returned part of a bill line is worked out on the running total of the returned quantity, so returns in
 * parts add up to the billed line exactly (same idea as receipts). The same goes for the withholding (PPh): the
 * vendor's PPh is taken back in proportion to the net amount returned.
 *
 * `finalAmount` is what the return takes off what is owed to the vendor: the net amount plus tax, less the
 * withholding that no longer applies.
 * @param {Object} bill
 * @param {Array<{_id, quantity: number, amount: number, discountAmount: number, taxAmount: number,
 *   returnedQty?: number}>} bill.items
 * @param {number} bill.subtotal
 * @param {number} bill.discountAmount
 * @param {number} bill.withholdingAmount
 * @param {number} [bill.returnedNet] - net amount returned by earlier returns
 * @param {number} [bill.returnedWithholding] - withholding taken back by earlier returns
 * @param {Array<{billItem, quantity: number}>} lines - what is returned, per bill item
 * @param {number} [precision=2]
 * @returns {{items: Array, amount: number, discountAmount: number, net: number, taxAmount: number,
 *   withholdingAmount: number, finalAmount: number}}
 * @throws {Error} with `code` `UNKNOWN_ITEM`, `DUPLICATE_ITEM` or `OVER_RETURN`
 */
const calculateReturn = (bill, lines, precision = 2) => {
  const fail = (code, message) => Object.assign(new Error(message), { code });
  const seen = new Set();

  const items = lines.map((line) => {
    const billItem = bill.items.find((i) => String(i._id) === String(line.billItem));
    if (!billItem) throw fail('UNKNOWN_ITEM', 'Item tidak ada di tagihan');
    if (seen.has(String(billItem._id))) throw fail('DUPLICATE_ITEM', 'Item tagihan tidak boleh dobel');
    seen.add(String(billItem._id));

    const before = billItem.returnedQty || 0;
    const after = round(before + line.quantity, 4);
    if (after > round(billItem.quantity, 4)) {
      throw fail('OVER_RETURN', `Jumlah retur melebihi jumlah yang ditagih (sisa ${round(billItem.quantity - before, 4)})`);
    }
    // the part of the line that this return adds to what was returned before
    const part = (value) =>
      round(
        proportionalAmount(value, billItem.quantity, after, precision) -
          proportionalAmount(value, billItem.quantity, before, precision),
        precision
      );
    const taxDetails = (billItem.taxDetails || []).map((detail) => ({
      ...(detail.toObject ? detail.toObject() : detail),
      dppAmount: part(detail.dppAmount || 0),
      tax: detail.tax,
      account: detail.account,
      amount: part(detail.amount || 0),
    }));
    return {
      billItem: billItem._id,
      quantity: line.quantity,
      amount: part(billItem.amount),
      discountAmount: part(billItem.discountAmount || 0),
      taxAmount: taxDetails.length
        ? round(
            taxDetails.reduce((total, detail) => total + detail.amount, 0),
            precision
          )
        : part(billItem.taxAmount || 0),
      taxDetails,
    };
  });

  const sum = (field) =>
    round(
      items.reduce((total, item) => total + item[field], 0),
      precision
    );
  const amount = sum('amount');
  const discountAmount = sum('discountAmount');
  const taxAmount = sum('taxAmount');
  const net = round(amount - discountAmount, precision);

  // the withholding follows the net amount: when everything is returned, all of it is taken back
  const billNet = round(bill.subtotal - bill.discountAmount, precision);
  const returnedNet = round((bill.returnedNet || 0) + net, precision);
  const target =
    billNet > 0 && bill.withholdingAmount > 0
      ? round(Math.min(bill.withholdingAmount, (bill.withholdingAmount * returnedNet) / billNet), precision)
      : 0;
  const withholdingAmount = Math.max(0, round(target - (bill.returnedWithholding || 0), precision));

  return {
    items,
    amount,
    discountAmount,
    net,
    taxAmount,
    withholdingAmount,
    finalAmount: round(net + taxAmount - withholdingAmount, precision),
  };
};

module.exports = { calculateReturn };
