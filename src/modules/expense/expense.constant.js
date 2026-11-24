/**
 * Expense (biaya): money that goes out for something other than buying goods for sale (electricity, internet, salary).
 * Paid at once: PAID, one journal (Dr expense, Cr cash/bank). Pay later: UNPAID (Dr expense, Cr accounts payable), then
 * PARTIAL / PAID as payments (`ExpensePayment`, Dr accounts payable, Cr cash/bank) are recorded. VOID reverses the journal.
 */
const EXPENSE_STATUS = {
  UNPAID: 'UNPAID',
  PARTIAL: 'PARTIAL',
  PAID: 'PAID',
  VOID: 'VOID',
};

const EXPENSE_STATUS_LABEL = {
  [EXPENSE_STATUS.UNPAID]: 'Belum dibayar',
  [EXPENSE_STATUS.PARTIAL]: 'Dibayar sebagian',
  [EXPENSE_STATUS.PAID]: 'Lunas',
  [EXPENSE_STATUS.VOID]: 'Dibatalkan',
};

/** Statuses that still owe money, so a payment can be recorded. */
const EXPENSE_PAYABLE_STATUSES = [EXPENSE_STATUS.UNPAID, EXPENSE_STATUS.PARTIAL];

const EXPENSE_PAYMENT_STATUS = {
  PAID: 'PAID',
  VOID: 'VOID',
};

/** `sourceType` of the journals; both start with `EXPENSE`, so the journal menu cannot void them. */
const EXPENSE_JOURNAL_SOURCE = {
  EXPENSE: 'EXPENSE',
  PAYMENT: 'EXPENSE_PAYMENT',
};

/** Expense lines must use accounts of these categories (same as petty cash vouchers). */
const EXPENSE_CATEGORY_IDS = ['BOP', 'BLN', 'HPP'];

module.exports = {
  EXPENSE_STATUS,
  EXPENSE_STATUS_LABEL,
  EXPENSE_PAYABLE_STATUSES,
  EXPENSE_PAYMENT_STATUS,
  EXPENSE_JOURNAL_SOURCE,
  EXPENSE_CATEGORY_IDS,
};
