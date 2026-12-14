const { round } = require('../../utils/math');

const cents = (value) => Math.round(value * 100);

const billItemCost = (item) =>
  round(item.amount - (item.capitalizeDiscount ? item.discountAmount || 0 : 0) + (item.freightAmount || 0), 2);

/** Signed purchase-price difference for one stocked bill line with a receipt accrual. */
const inventoryPriceVarianceOf = (item) => {
  const accrual = item.accrualCleared || 0;
  if (!item.isInventory || accrual <= 0) return 0;
  return round(billItemCost(item) - accrual, 2);
};

/** A stocked line with a receipt needs the variance account when its billed cost differs from its accrual. */
const hasInventoryPriceVariance = (items) => items.some((item) => inventoryPriceVarianceOf(item) !== 0);

/** Reclass an old bill variance: reverse its inventory side and post the same signed amount to purchase variance. */
const buildInventoryVarianceReclassificationLines = ({ inventoryAccount, adjustmentAccount, variance, description }) => {
  const amount = round(variance, 2);
  if (!amount) return [];
  if (!inventoryAccount || !adjustmentAccount) throw new Error('Akun persediaan dan penyesuaian harga harus ditentukan');
  if (String(inventoryAccount) === String(adjustmentAccount))
    throw new Error('Akun persediaan dan penyesuaian harga harus berbeda');
  const inventoryCorrection = -amount;
  return [
    {
      account: inventoryAccount,
      description,
      debit: inventoryCorrection > 0 ? inventoryCorrection : 0,
      credit: inventoryCorrection < 0 ? -inventoryCorrection : 0,
    },
    {
      account: adjustmentAccount,
      description,
      debit: amount > 0 ? amount : 0,
      credit: amount < 0 ? -amount : 0,
    },
  ];
};

/**
 * Journal lines of a verified bill (one journal per document). Pure function: accounts are already resolved.
 *
 *   Dr expense / inventory      cost that is not covered by a receipt
 *   Dr/Cr purchase price variance for a stocked item when its bill differs from the receipt accrual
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
 *   capitalizeDiscount: boolean, isInventory: boolean, accrualCleared: number}>} params.items
 * @param {Object} params.accounts - `{ payable, discount, withholding, accrual, retention, inventoryPriceAdjustment }`
 *   (`null` when not needed)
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
    const cost = billItemCost(item);
    if (!item.capitalizeDiscount) expensedDiscount = round(expensedDiscount + discount, 2);
    const accrual = item.accrualCleared || 0;
    // A receipt has already posted the stocked value to inventory and the stock ledger. Keep its value there;
    // book a later vendor-price difference to the same purchase variance account used by PO price changes.
    const costAccount = item.isInventory && accrual > 0 ? accounts.inventoryPriceAdjustment : item.expenseAccount;
    post(
      costAccount,
      round(cost - accrual, 2),
      item.isInventory && accrual > 0 ? 'penyesuaian harga persediaan' : 'beban/persediaan'
    );
    post(accounts.accrual, accrual, 'hutang belum ditagih');
    if (item.taxAccounts && item.taxAccounts.length) {
      item.taxAccounts.forEach(({ account, amount }) => post(account, amount, 'pajak pembelian'));
    } else {
      post(item.taxAccount, item.taxAmount || 0, 'pajak pembelian');
    }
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

module.exports = {
  buildBillJournalLines,
  hasInventoryPriceVariance,
  inventoryPriceVarianceOf,
  buildInventoryVarianceReclassificationLines,
};
