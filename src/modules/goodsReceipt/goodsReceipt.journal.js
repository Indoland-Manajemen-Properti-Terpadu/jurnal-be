const { round } = require('../../utils/math');

/**
 * Journal lines of a goods receipt: the goods or services received are recognised before the vendor's bill
 * arrives (accrual basis), so the liability is not missing at period end.
 *   Dr expense / inventory   value of what was received (PO price, without tax and discount)
 *     Cr unbilled payable    the same, until the bill clears it
 * Pure function: accounts are already resolved. Returns no lines when nothing is accrued.
 * @param {Object} params
 * @param {Array<{account, amount: number}>} params.items - accrued value per expense or inventory account
 * @param {*} params.accrualAccount - unbilled payable account
 * @param {string} params.description
 * @returns {Array<{account, description, debit: number, credit: number}>}
 */
const buildReceiptJournalLines = ({ items, accrualAccount, description }) => {
  const perAccount = new Map();
  items.forEach(({ account, amount }) => {
    if (!amount) return;
    const key = String(account);
    const current = perAccount.get(key) || { account, amount: 0 };
    current.amount = round(current.amount + amount, 2);
    perAccount.set(key, current);
  });

  const debits = [...perAccount.values()].filter((entry) => entry.amount > 0);
  if (debits.length === 0) return [];
  if (!accrualAccount) throw new Error('Akun hutang belum ditagih belum ditentukan');

  const total = round(
    debits.reduce((sum, entry) => sum + entry.amount, 0),
    2
  );
  return [
    ...debits.map(({ account, amount }) => ({ account, description, debit: amount, credit: 0 })),
    { account: accrualAccount, description, debit: 0, credit: total },
  ];
};

module.exports = { buildReceiptJournalLines };
