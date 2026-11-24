/**
 * Pure expense formulas and journal lines (no database), so they can be unit tested.
 * Amounts are rounded to the decimal precision of the site (`utils/money.js`); totals add the rounded lines, so a
 * journal made from them always balances.
 */
const { roundMoney } = require('../../utils/money');
const { EXPENSE_STATUS } = require('./expense.constant');

// compare amounts in 1/10000 (the largest precision) so rounding noise never unbalances a journal
const units = (value) => Math.round(value * 10000);

/**
 * Totals of an expense.
 * @param {Object} data
 * @param {Array<{amount: number, taxRate?: number}>} data.lines - amount before tax; tax is added on top
 * @param {Array<{amount: number}>} [data.deductions] - amounts taken out of what is paid (e.g. a cash advance)
 * @param {number} [precision=2]
 * @returns {{lines: Array, subtotal: number, taxAmount: number, totalAmount: number, deductionAmount: number, netAmount: number}}
 * @throws {Error} when the deductions are not less than the total
 */
const calculateExpense = ({ lines, deductions = [] }, precision = 2) => {
  const priced = lines.map((line) => {
    const amount = roundMoney(line.amount, precision);
    return { ...line, amount, taxAmount: line.taxRate ? roundMoney((amount * line.taxRate) / 100, precision) : 0 };
  });
  const sum = (values) =>
    roundMoney(
      values.reduce((acc, v) => acc + v, 0),
      precision
    );
  const subtotal = sum(priced.map((l) => l.amount));
  const taxAmount = sum(priced.map((l) => l.taxAmount));
  const totalAmount = sum([subtotal, taxAmount]);
  const deductionAmount = sum(deductions.map((d) => roundMoney(d.amount, precision)));
  if (units(deductionAmount) >= units(totalAmount)) throw new Error('Potongan harus lebih kecil dari total biaya');
  return {
    lines: priced,
    subtotal,
    taxAmount,
    totalAmount,
    deductionAmount,
    netAmount: roundMoney(totalAmount - deductionAmount, precision),
  };
};

/**
 * Journal lines of an expense.
 *   Dr expense account   per line, before tax
 *   Dr purchase tax      tax of the line
 *     Cr deduction account  per deduction (e.g. employee receivable)
 *     Cr cash/bank (paid at once) or accounts payable (pay later)  what is left to pay
 * @param {Object} params
 * @param {Array<{expenseAccount, taxAccount?, amount: number, taxAmount: number}>} params.lines
 * @param {Array<{account, amount: number}>} params.deductions
 * @param {*} params.creditAccount
 * @param {number} params.netAmount
 * @param {string} params.description
 * @returns {Array<{account, description, debit: number, credit: number}>}
 * @throws {Error} when an account is missing or the lines do not balance
 */
const buildExpenseJournalLines = ({ lines, deductions = [], creditAccount, netAmount, description }) => {
  // signed amount per account: debit positive, credit negative
  const net = new Map();
  const post = (account, signed, what) => {
    if (!signed) return;
    if (!account) throw new Error(`Akun ${what} belum ditentukan`);
    const key = String(account);
    const current = net.get(key) || { account, amount: 0 };
    current.amount += signed;
    net.set(key, current);
  };
  lines.forEach((l) => {
    post(l.expenseAccount, l.amount, 'biaya');
    post(l.taxAccount, l.taxAmount, 'pajak');
  });
  deductions.forEach((d) => post(d.account, -d.amount, 'potongan'));
  post(creditAccount, -netAmount, 'pembayaran/hutang');

  const result = [...net.values()]
    .filter((e) => units(e.amount) !== 0)
    .map(({ account, amount }) => ({
      account,
      description,
      debit: amount > 0 ? amount : 0,
      credit: amount < 0 ? -amount : 0,
    }));
  const debit = result.reduce((acc, l) => acc + units(l.debit), 0);
  const credit = result.reduce((acc, l) => acc + units(l.credit), 0);
  if (debit !== credit) throw new Error('Jurnal biaya tidak seimbang');
  return result;
};

/** Journal lines of a payment of an unpaid expense: Dr accounts payable, Cr cash/bank. */
const buildExpensePaymentJournalLines = ({ payableAccount, depositAccount, amount, description }) => [
  { account: payableAccount, description, debit: amount, credit: 0 },
  { account: depositAccount, description, debit: 0, credit: amount },
];

/** What is still owed on an expense. */
const expenseRemaining = (expense, precision = 2) =>
  Math.max(0, roundMoney(expense.netAmount - expense.paidAmount, precision));

/** Status of an unpaid or partly paid expense after its paid amount changed. */
const expenseStatusAfterPayment = (expense, precision = 2) => {
  if (units(expenseRemaining(expense, precision)) === 0) return EXPENSE_STATUS.PAID;
  return units(expense.paidAmount) > 0 ? EXPENSE_STATUS.PARTIAL : EXPENSE_STATUS.UNPAID;
};

/** Past its due date and still owing money. `today` is a Date. */
const isOverdue = (expense, today = new Date()) =>
  !!expense.dueDate &&
  [EXPENSE_STATUS.UNPAID, EXPENSE_STATUS.PARTIAL].includes(expense.status) &&
  new Date(expense.dueDate) < new Date(today.toDateString());

module.exports = {
  calculateExpense,
  buildExpenseJournalLines,
  buildExpensePaymentJournalLines,
  expenseRemaining,
  expenseStatusAfterPayment,
  isOverdue,
};
