const round = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;

const balancesOf = (advance) => {
  const cashOutstanding = round(
    Number(advance.disbursedAmount || 0) - Number(advance.usedAmount || 0) - Number(advance.refundedAmount || 0)
  );
  const reimbursementOutstanding = round(
    Number(advance.reimbursementDueAmount || 0) - Number(advance.reimbursedAmount || 0)
  );
  return {
    cashOutstanding: Math.max(0, cashOutstanding),
    reimbursementOutstanding: Math.max(0, reimbursementOutstanding),
  };
};

const isOverdue = (advance, now = new Date()) => {
  const { cashOutstanding, reimbursementOutstanding } = balancesOf(advance);
  return Boolean(
    advance.dueDate &&
      new Date(advance.dueDate).getTime() < new Date(now).setHours(0, 0, 0, 0) &&
      (cashOutstanding > 0 || reimbursementOutstanding > 0)
  );
};

const settlementSplit = (amount, cashOutstanding) => {
  const total = round(amount);
  const available = round(cashOutstanding);
  const usedAmount = Math.max(0, Math.min(total, available));
  return { usedAmount, reimbursementAmount: Math.max(0, round(total - usedAmount)) };
};

const assertCloseable = ({ advance, hasOpenExpenses }) => {
  const { cashOutstanding, reimbursementOutstanding } = balancesOf(advance);
  if (hasOpenExpenses) return { ok: false, reason: 'Masih ada biaya terkait yang menunggu verifikasi atau persetujuan' };
  if (cashOutstanding > 0) return { ok: false, reason: 'Sisa uang muka harus dikembalikan sebelum ditutup' };
  if (reimbursementOutstanding > 0) return { ok: false, reason: 'Penggantian karyawan harus dibayar sebelum ditutup' };
  return { ok: true, reason: '' };
};

module.exports = { balancesOf, isOverdue, settlementSplit, assertCloseable, round };
