const { round } = require('../../utils/math');

const cents = (value) => Math.round(value * 100);

/**
 * Journal lines of a verified bill (one journal per document). Pure function: accounts are already resolved.
 *
 *   Dr expense / inventory      cost of the item on this bill (with its freight), less what the receipt already accrued
 *                               (the difference is a price difference and may be a credit)
 *   Dr unbilled payable         the accrual that the receipt posted for the billed quantity
 *   Dr input VAT                tax of the item
 *     Cr accounts payable       final amount (total - withholding)
 *     Cr purchase discount      discount of items that are not stocked
 *     Cr withholding payable    PPh withheld from the vendor
 *     Cr retention payable      retention (retensi) the termin holds back until the maintenance period is over
 *
 * The cost of a stocked item is its amount less its share of the discount (the discount lowers the cost of
 * the inventory); the discount of any other item is shown on the discount account. It balances because
 * `finalAmount = subtotal - discount + tax - retention - withholding`.
 * @param {Object} params
 * @param {Array<{expenseAccount, taxAccount, amount: number, discountAmount: number, freightAmount?: number, taxAmount: number,
 *   capitalizeDiscount: boolean, accrualCleared: number}>} params.items
 * @param {Object} params.accounts - `{ payable, discount, withholding, accrual, retention }` (`null` when not needed)
 * @param {Object} params.amounts - `{ withholdingAmount, retentionAmount, finalAmount }`
 * @param {string} params.description
 * @returns {Array<{account, description, debit: number, credit: number}>}
 * @throws {Error} when an account is missing or the lines do not balance
 */
const buildBillJournalLines = ({ items, accounts, amounts, description }) => {
  // signed amount per account: debit positive, credit negative
  const net = new Map();
  const post = (account, signed, what) => {
    if (!signed) return;
    if (!account) throw new Error(`Akun ${what} belum ditentukan`);
    const key = String(account);
    const current = net.get(key) || { account, amount: 0 };
    current.amount = round(current.amount + signed, 2);
    net.set(key, current);
  };

  let expensedDiscount = 0;
  items.forEach((item) => {
    const discount = item.discountAmount || 0;
    // the freight of the line belongs to its cost, like the receipt booked it
    const cost = round(item.amount - (item.capitalizeDiscount ? discount : 0) + (item.freightAmount || 0), 2);
    if (!item.capitalizeDiscount) expensedDiscount = round(expensedDiscount + discount, 2);
    const accrual = item.accrualCleared || 0;
    post(item.expenseAccount, round(cost - accrual, 2), 'beban/persediaan');
    post(accounts.accrual, accrual, 'hutang belum ditagih');
    post(item.taxAccount, item.taxAmount || 0, 'PPN masukan');
  });
  post(accounts.payable, -amounts.finalAmount, 'hutang usaha');
  post(accounts.discount, -expensedDiscount, 'diskon pembelian');
  post(accounts.withholding, -(amounts.withholdingAmount || 0), 'hutang PPh');
  post(accounts.retention, -(amounts.retentionAmount || 0), 'hutang retensi');

  const lines = [...net.values()]
    .filter((entry) => entry.amount !== 0)
    .map(({ account, amount }) => ({
      account,
      description,
      debit: amount > 0 ? amount : 0,
      credit: amount < 0 ? -amount : 0,
    }));

  const debit = lines.reduce((sum, l) => sum + l.debit, 0);
  const credit = lines.reduce((sum, l) => sum + l.credit, 0);
  if (cents(debit) !== cents(credit)) {
    throw new Error(`Jurnal tagihan tidak seimbang (debit ${round(debit, 2)}, kredit ${round(credit, 2)})`);
  }
  return lines;
};

module.exports = { buildBillJournalLines };
