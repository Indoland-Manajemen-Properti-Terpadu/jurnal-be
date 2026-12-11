const { roundMoney } = require('../../utils/money');
const { sourceStageOfBill } = require('./paymentRequest.vouchers');

const VENDOR_OPTION_SOURCE = { ADVANCE: 'ADVANCE', REGULAR: 'REGULAR' };
const idOf = (value) => (value && value._id ? value._id : value) || null;

/** Summarize only verified bills that still have an amount free for a new payment request. */
const vendorOptionsOf = ({ bills, held, orders, vendorNames, source, precision }) => {
  const totals = new Map();
  bills.forEach((bill) => {
    const isAdvance = sourceStageOfBill(bill, orders) === 'ADVANCE';
    if (isAdvance !== (source === VENDOR_OPTION_SOURCE.ADVANCE)) return;
    const vendor = String(idOf(bill.vendor));
    const free = Math.max(0, Number(bill.remainingAmount || 0) - Number(held.get(String(bill._id)) || 0));
    if (!vendor || vendor === 'null' || free <= 0) return;
    const row = totals.get(vendor) || {
      vendor,
      vendorName: vendorNames.get(vendor) || '',
      billCount: 0,
      availableAmount: 0,
    };
    row.billCount += 1;
    row.availableAmount += free;
    totals.set(vendor, row);
  });
  return [...totals.values()]
    .map((row) => ({ ...row, availableAmount: roundMoney(row.availableAmount, precision) }))
    .sort((a, b) => a.vendorName.localeCompare(b.vendorName, 'id') || a.vendor.localeCompare(b.vendor));
};

module.exports = { VENDOR_OPTION_SOURCE, vendorOptionsOf };
