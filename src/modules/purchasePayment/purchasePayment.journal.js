const { round } = require('../../utils/math');

const cents = (value) => Math.round(value * 100);

/**
 * Journal lines of a paid voucher. Pure function: accounts are already resolved.
 *   Dr accounts payable   per payable account of the paid bills
 *   Dr bank fee expense   fee charged on this payment (if any)
 *     Cr cash / bank      vendor payment plus the fee
 * @param {Object} params
 * @param {Array<{account, amount: number}>} params.payables - amount paid per payable account
 * @param {*} params.depositAccount - cash or bank account the money leaves
 * @param {*} [params.feeAccount] - mapped bank fee expense account
 * @param {number} [params.feeAmount]
 * @param {string} params.description
 * @returns {Array<{account, description, debit: number, credit: number}>}
 */
const buildPaymentJournalLines = ({ payables, depositAccount, feeAccount, feeAmount = 0, description }) => {
  const perAccount = new Map();
  payables.forEach(({ account, amount }) => {
    const key = String(account);
    const current = perAccount.get(key) || { account, amount: 0 };
    current.amount = round(current.amount + amount, 2);
    perAccount.set(key, current);
  });

  const lines = [...perAccount.values()].map(({ account, amount }) => ({ account, description, debit: amount, credit: 0 }));
  if (feeAmount > 0) {
    if (!feeAccount) throw new Error('Akun biaya admin bank belum diatur');
    lines.push({ account: feeAccount, description: `Biaya admin - ${description}`, debit: feeAmount, credit: 0 });
  }
  const totalDebit = round(
    lines.reduce((sum, l) => sum + l.debit, 0),
    2
  );
  lines.push({ account: depositAccount, description, debit: 0, credit: totalDebit });

  const credit = lines.reduce((sum, l) => sum + l.credit, 0);
  const debit = lines.reduce((sum, l) => sum + l.debit, 0);
  if (cents(debit) !== cents(credit)) throw new Error('Jurnal pembayaran tidak seimbang');
  return lines;
};

module.exports = { buildPaymentJournalLines };
