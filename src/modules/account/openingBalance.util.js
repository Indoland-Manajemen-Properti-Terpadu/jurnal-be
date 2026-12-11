const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');

const toCents = (value) => Math.round((Number(value) || 0) * 100);

/**
 * Validate opening balance input and turn it into journal lines.
 * Rules: each account appears once, amounts are non-negative, an account carries
 * either debit or credit (not both). Zero rows are dropped. Amounts are handled in cents
 * to avoid float noise. Any imbalance is returned as `difference` (debit - credit);
 * the caller books it to the opening balance equity account with `balanceWithEquity`.
 * @param {Array<{account: string, debit?: number, credit?: number}>} balances
 * @param {Object} [options] allowEmpty is reserved for resetting an already published balance
 * @returns {{lines: Array<{account: string, debit?: number, credit?: number}>, totalDebit: number, totalCredit: number, difference: number}}
 */
const buildOpeningBalanceLines = (balances, { allowEmpty = false } = {}) => {
  if (!Array.isArray(balances) || (!allowEmpty && balances.length === 0)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Saldo awal tidak boleh kosong');
  }

  const seen = new Set();
  const lines = [];
  let debitCents = 0;
  let creditCents = 0;

  balances.forEach((row) => {
    const accountId = `${row.account}`;
    if (seen.has(accountId)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Akun tidak boleh duplikat pada saldo awal');
    }
    seen.add(accountId);

    const debit = toCents(row.debit);
    const credit = toCents(row.credit);
    if (debit < 0 || credit < 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Nilai debit/kredit saldo awal tidak boleh negatif');
    }
    if (debit > 0 && credit > 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Satu akun hanya boleh diisi debit atau kredit, bukan keduanya');
    }
    if (debit === 0 && credit === 0) return;

    debitCents += debit;
    creditCents += credit;
    lines.push(debit > 0 ? { account: row.account, debit: debit / 100 } : { account: row.account, credit: credit / 100 });
  });

  if (!allowEmpty && lines.length === 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Saldo awal tidak boleh kosong');
  }

  return {
    lines,
    totalDebit: debitCents / 100,
    totalCredit: creditCents / 100,
    difference: (debitCents - creditCents) / 100,
  };
};

/**
 * Book the debit/credit difference to the opening balance equity account.
 * Debits above credits are balanced with a credit on equity, and vice versa. When the equity account
 * is already among the lines, the difference is merged into its line (net on the credit side).
 * @param {Array<{account: string, debit?: number, credit?: number}>} lines
 * @param {number} difference - total debit minus total credit
 * @param {string} equityAccountId
 * @returns {Array<{account: string, debit?: number, credit?: number}>}
 */
const balanceWithEquity = (lines, difference, equityAccountId) => {
  const diffCents = toCents(difference);
  if (diffCents === 0) return lines;

  const equityId = `${equityAccountId}`;
  const existing = lines.find((line) => `${line.account}` === equityId);
  const others = lines.filter((line) => line !== existing);
  const netCreditCents = diffCents + (existing ? toCents(existing.credit) - toCents(existing.debit) : 0);

  if (netCreditCents === 0) return others;
  const equityLine =
    netCreditCents > 0
      ? { account: equityAccountId, credit: netCreditCents / 100 }
      : { account: equityAccountId, debit: -netCreditCents / 100 };
  return [...others, equityLine];
};

module.exports = { buildOpeningBalanceLines, balanceWithEquity };
