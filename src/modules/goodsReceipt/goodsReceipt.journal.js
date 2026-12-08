const { round } = require('../../utils/math');

/**
 * Journal lines of a goods receipt: the goods or services received are recognised before the vendor's bill
 * arrives (accrual basis), so the liability is not missing at period end.
 *   Dr expense / inventory      value of what was received (PO price, without tax and discount) and its share of
 *                               the paid faktur DP
 *     Cr unbilled payable       the value received, until the bill clears it
 *     Cr purchase advance       the share of the faktur DP, moved from Uang Muka Pembelian to the cost
 * Pure function: accounts are already resolved. Returns no lines when nothing is accrued.
 * @param {Object} params
 * @param {Array<{account, amount: number}>} params.items - debit per expense or inventory account (DP share included)
 * @param {*} params.accrualAccount - unbilled payable account
 * @param {{account: *, amount: number}} [params.advance] - the DP share credited to Uang Muka Pembelian
 * @param {string} params.description
 * @returns {Array<{account, description, debit: number, credit: number}>}
 */
const buildReceiptJournalLines = ({ items, accrualAccount, advance = null, description }) => {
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

  const total = round(
    debits.reduce((sum, entry) => sum + entry.amount, 0),
    2
  );
  const advanceAmount = advance ? round(advance.amount || 0, 2) : 0;
  if (advanceAmount > 0 && !advance.account) throw new Error('Akun uang muka pembelian belum ditentukan');
  if (advanceAmount > total) throw new Error('Bagian uang muka melebihi nilai penerimaan');
  const accrued = round(total - advanceAmount, 2);
  if (accrued > 0 && !accrualAccount) throw new Error('Akun hutang belum ditagih belum ditentukan');
  return [
    ...debits.map(({ account, amount }) => ({ account, description, debit: amount, credit: 0 })),
    ...(accrued > 0 ? [{ account: accrualAccount, description, debit: 0, credit: accrued }] : []),
    ...(advanceAmount > 0 ? [{ account: advance.account, description, debit: 0, credit: advanceAmount }] : []),
  ];
};

module.exports = { buildReceiptJournalLines };
