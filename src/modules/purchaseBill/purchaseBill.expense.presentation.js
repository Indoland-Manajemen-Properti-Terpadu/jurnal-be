/** Read-only expense values, including requests whose payable has not been posted yet. */
const { EXPENSE_STAGE } = require('./purchaseBill.constant');
const { EXPENSE_CATEGORIES } = require('./purchaseBill.expense');

const n = (value) => Number(value || 0);
const expenseName = (item) =>
  item.expenseCategoryName ||
  EXPENSE_CATEGORIES.find((c) => c.id === item.expenseCategory)?.name ||
  item.expenseCategory ||
  item.description ||
  'Biaya tanpa nama';

/** Preserve saved tax amounts and gross submissions; do not reprice historical documents using current tax rates. */
const expenseAmounts = (doc) => {
  const lines = (doc.items || []).map((item) => {
    const add = n(item.taxAmount);
    const gross =
      item.expenseGross == null ? n(item.amount ?? n(item.quantity) * n(item.unitPrice)) + add : n(item.expenseGross);
    const dpp = gross - add;
    return { ...item, name: expenseName(item), dpp, gross, add, deduct: n(item.expenseWithholdingAmount) };
  });
  const sum = (key) => lines.reduce((total, line) => total + line[key], 0);
  const posted = doc.expenseStage === EXPENSE_STAGE.POSTED || (!doc.expenseStage && doc.status !== 'DRAFT');
  const dpp = posted && doc.subtotal != null ? n(doc.subtotal) : sum('dpp');
  const add = posted && doc.taxAmount != null ? n(doc.taxAmount) : sum('add');
  const gross = posted && doc.total != null ? n(doc.total) : sum('gross');
  const deduct = n(doc.withholdingAmount) || sum('deduct');
  const net = posted && doc.finalAmount != null ? n(doc.finalAmount) : gross - deduct;
  const settled = n(doc.paidAmount) + n(doc.returnedAmount) + n(doc.creditAppliedAmount);
  const paidDirect = !!doc.paidDirect && posted;
  const cancelled = doc.expenseStage === EXPENSE_STAGE.CANCELLED || doc.status === 'VOID';
  const remaining = posted && !paidDirect && !cancelled ? Math.max(0, net - settled) : 0;
  return { lines, dpp, add, gross, deduct, net, remaining };
};

module.exports = { expenseName, expenseAmounts };
