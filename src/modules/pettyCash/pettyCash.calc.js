/**
 * Pure petty cash formulas (no database access) so they can be unit tested in isolation.
 *
 * Imprest invariant kept by this module:
 *   cashBalance + pendingVoucherAmount + pendingPocketAdjustment + outstandingAdvanceAmount - unsettledVariance = pagu
 * where `unsettledVariance` is signed (short is negative).
 */
const moment = require('moment-timezone');
const { DENOMINATIONS, VARIANCE_TYPE, APP_TIMEZONE } = require('./pettyCash.constant');

/**
 * Round a money amount to 2 decimals (half away from zero).
 * @param {number} value
 * @returns {number}
 */
const round2 = (value) => {
  const n = Number(value) || 0;
  return (Math.sign(n) * Math.round((Math.abs(n) + Number.EPSILON) * 100)) / 100;
};

/** Sum money amounts without accumulating float noise. */
const sumMoney = (values) => round2(values.reduce((acc, v) => acc + Math.round((Number(v) || 0) * 100), 0) / 100);

/**
 * Total physical cash of a denomination count.
 * @param {Object} denominations - e.g. { "100000": 12, "50000": 4, coins: { "500": 3 } }
 * @returns {number}
 */
const totalDenominations = (denominations = {}) => {
  const notes = DENOMINATIONS.notes.map((value) => Number(value) * (Number(denominations[value]) || 0));
  const coins = DENOMINATIONS.coins.map((value) => Number(value) * (Number((denominations.coins || {})[value]) || 0));
  return sumMoney([...notes, ...coins]);
};

/**
 * Result of a cash count (opname).
 * @param {Object} params
 * @param {number} params.pagu
 * @param {number} params.pendingVoucherTotal - vouchers handed out and not yet replenished
 * @param {number} params.outstandingAdvanceTotal - cash advances not yet accounted for
 * @param {number} params.physicalCash
 * @returns {{ expectedCash: number, varianceAmount: number, varianceType: string }}
 */
const countResult = ({ pagu, pendingVoucherTotal, outstandingAdvanceTotal = 0, physicalCash }) => {
  const expectedCash = round2(pagu - pendingVoucherTotal - outstandingAdvanceTotal);
  const varianceAmount = round2(physicalCash - expectedCash);
  let varianceType = VARIANCE_TYPE.BALANCED;
  if (varianceAmount < 0) varianceType = VARIANCE_TYPE.SHORT;
  if (varianceAmount > 0) varianceType = VARIANCE_TYPE.OVER;
  return { expectedCash, varianceAmount, varianceType };
};

const varianceTypeOf = (variance) => {
  if (variance < 0) return VARIANCE_TYPE.SHORT;
  if (variance > 0) return VARIANCE_TYPE.OVER;
  return VARIANCE_TYPE.BALANCED;
};

/**
 * Result of a count over all pockets of a fund. Each pocket is expected to hold its cash book balance
 * minus the variance an earlier, not yet settled count already put in the cash book. The total expected
 * equals `pagu - pending vouchers - outstanding advances` (see `countResult`) while the invariant holds.
 * @param {Array<{ pocket: string, bookBalance: number, unsettledVariance: number, counted: number }>} pockets
 * @returns {{ pockets: Array<Object>, expectedCash: number, totalCounted: number, varianceAmount: number, varianceType: string }}
 */
const pocketCountResult = (pockets) => {
  const results = pockets.map((p) => {
    const expected = round2(p.bookBalance - (p.unsettledVariance || 0));
    const counted = round2(p.counted);
    return { ...p, bookBalance: round2(p.bookBalance), expected, counted, variance: round2(counted - expected) };
  });
  const varianceAmount = sumMoney(results.map((r) => r.variance));
  return {
    pockets: results,
    expectedCash: sumMoney(results.map((r) => r.expected)),
    totalCounted: sumMoney(results.map((r) => r.counted)),
    varianceAmount,
    varianceType: varianceTypeOf(varianceAmount),
  };
};

/**
 * Bank amount of a reimbursement: the selected vouchers plus a short, minus an over.
 * @param {number} voucherTotal
 * @param {number} varianceAmount - signed, short is negative
 * @returns {number}
 */
const reimbursementTotal = (voucherTotal, varianceAmount, pendingPocketAdjustment = 0) =>
  round2(voucherTotal + pendingPocketAdjustment - varianceAmount);

/**
 * Real-time balances of a fund.
 * @param {Object} params
 * @param {number} params.pagu
 * @param {number} params.cashBalance - last running balance of the cash book (physical cash)
 * @param {number} params.reservedAmount - vouchers waiting for approval and advances not yet handed out
 * @param {number} params.pendingVoucherAmount
 * @param {number} params.outstandingAdvanceAmount
 * @param {number} params.unsettledVariance - signed
 * @param {number} params.warningThresholdPct
 */
const fundBalances = ({
  pagu,
  cashBalance,
  reservedAmount = 0,
  pendingVoucherAmount = 0,
  pendingPocketAdjustment = 0,
  outstandingAdvanceAmount = 0,
  unsettledVariance = 0,
  warningThresholdPct = 20,
}) => {
  const availableCash = round2(cashBalance - reservedAmount);
  // advances still out are not replenished: they are not an expense until the receipts come back
  const replenishmentAmount = round2(pendingVoucherAmount + pendingPocketAdjustment - unsettledVariance);
  return {
    pagu: round2(pagu),
    cashBalance: round2(cashBalance),
    availableCash,
    reservedAmount: round2(reservedAmount),
    pendingVoucherAmount: round2(pendingVoucherAmount),
    pendingPocketAdjustment: round2(pendingPocketAdjustment),
    outstandingAdvanceAmount: round2(outstandingAdvanceAmount),
    unsettledVariance: round2(unsettledVariance),
    replenishmentAmount,
    availableCashRatio: pagu > 0 ? round2((availableCash / pagu) * 100) : 0,
    needsReplenishment: cashBalance <= (pagu * warningThresholdPct) / 100,
    isBalanced:
      round2(cashBalance + pendingVoucherAmount + pendingPocketAdjustment + outstandingAdvanceAmount - unsettledVariance) ===
      round2(pagu),
  };
};

/**
 * Deadline for uploading the receipts of a cash advance.
 * Counts `days` days after the disbursement day, skipping the excluded weekdays, and ends at 23:59:59
 * (timezone Asia/Jakarta) of the last counted day. `days = 0` means the end of the disbursement day.
 * @param {Date|string} disbursedAt
 * @param {Object} options
 * @param {number} options.days
 * @param {boolean} [options.excludeSaturday=false]
 * @param {boolean} [options.excludeSunday=false]
 * @returns {Date}
 */
const advanceDueDate = (disbursedAt, { days, excludeSaturday = false, excludeSunday = false }) => {
  const isExcluded = (m) => (excludeSaturday && m.day() === 6) || (excludeSunday && m.day() === 0);
  const due = moment(disbursedAt).tz(APP_TIMEZONE).startOf('day');
  let counted = 0;
  while (counted < days) {
    due.add(1, 'day');
    if (!isExcluded(due)) counted += 1;
  }
  return due.endOf('day').toDate();
};

/**
 * Cash that changes hands when the custodian verifies a settlement: positive = the requester returns
 * leftover cash to the fund, negative = the custodian pays the requester the extra spent.
 * Only the difference with what was already moved in an earlier verification is posted.
 * @param {number} advanceAmount
 * @param {number} actualTotal
 * @param {number} cashSettledNet - signed cash already moved by earlier verifications
 * @returns {number} signed delta to post in the cash book
 */
const settlementCashDelta = (advanceAmount, actualTotal, cashSettledNet = 0) =>
  round2(advanceAmount - actualTotal - cashSettledNet);

/**
 * Cash of an advance still in the hands of the requester.
 * @param {number} amount
 * @param {number} cashSettledNet
 */
const advanceOutstanding = (amount, cashSettledNet = 0) => round2(amount - cashSettledNet);

/**
 * Tax of a voucher line, computed from the tax rate.
 * @param {number} amount
 * @param {number} rate - percentage
 */
const lineTax = (amount, rate) => round2((amount * (Number(rate) || 0)) / 100);

/** Split a tax-inclusive cash payment into its expense base and input tax. */
const splitInclusiveTax = (total, rate) => {
  const gross = round2(total);
  const taxAmount = round2((gross * (Number(rate) || 0)) / (100 + (Number(rate) || 0)));
  return { amount: round2(gross - taxAmount), taxAmount };
};

/**
 * Debit/credit lines of a reimbursement journal.
 * @param {Object} params
 * @param {Array<{account: string, amount: number}>} params.expenses - per expense account (already grouped)
 * @param {Array<{account: string, amount: number}>} params.taxes - per input VAT account (already grouped)
 * @param {number} params.varianceAmount - signed, short is negative
 * @param {string|null} params.varianceAccount
 * @param {string} params.bankAccount
 * @param {number} params.totalAmount
 * @returns {Array<{account: string, debit: number, credit: number}>}
 */
const reimbursementJournalLines = ({
  expenses,
  taxes,
  varianceAmount,
  varianceAccount,
  bankAccount,
  totalAmount,
  pendingPocketAdjustment = 0,
  postedVoucherAmount = 0,
  fundAccount = null,
}) => {
  const lines = [
    ...expenses.filter((e) => e.amount > 0).map((e) => ({ account: e.account, debit: round2(e.amount), credit: 0 })),
    ...taxes.filter((t) => t.amount > 0).map((t) => ({ account: t.account, debit: round2(t.amount), credit: 0 })),
  ];
  if (varianceAmount < 0) lines.push({ account: varianceAccount, debit: round2(-varianceAmount), credit: 0 });
  if (varianceAmount > 0) lines.push({ account: varianceAccount, debit: 0, credit: round2(varianceAmount) });
  const postedCash = pendingPocketAdjustment + postedVoucherAmount;
  if (postedCash > 0) lines.push({ account: fundAccount, debit: round2(postedCash), credit: 0 });
  if (postedCash < 0) lines.push({ account: fundAccount, debit: 0, credit: round2(-postedCash) });
  lines.push({ account: bankAccount, debit: 0, credit: round2(totalAmount) });
  return lines;
};

/** Whether total debit equals total credit (compared in cents). */
const isBalanced = (lines) => sumMoney(lines.map((l) => l.debit || 0)) === sumMoney(lines.map((l) => l.credit || 0));

/** Limits and approval use the full daily amount, so splitting a payment does not bypass review. */
const dailyRecipientDecision = ({ priorAmount, currentAmount, limit, approvalThreshold }) => {
  const dailyTotal = round2(priorAmount + currentAmount);
  return { dailyTotal, exceedsLimit: dailyTotal > limit, needsApproval: dailyTotal >= approvalThreshold };
};

const normalizeEvidenceNumber = (value) =>
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();

/**
 * Post expenses on each voucher date and replenish the petty cash account on the bank transfer date.
 * `taxAccount` is the purchase tax account resolved by the service for each taxed line.
 */
const datedReimbursementJournals = ({
  vouchers,
  fundAccount,
  bankAccount,
  varianceAmount,
  varianceAccount,
  totalAmount,
  disbursementDate,
}) => {
  const byDate = new Map();
  vouchers.forEach((voucher) => {
    if (voucher.expenseJournal) return;
    const date = moment.utc(voucher.transactionDate).format('YYYY-MM-DD');
    if (!byDate.has(date)) byDate.set(date, { date, kind: 'VOUCHER', lines: [], total: 0 });
    const entry = byDate.get(date);
    voucher.lines.forEach((line) => {
      if (line.amount > 0) entry.lines.push({ account: line.expenseAccount, debit: round2(line.amount), credit: 0 });
      if (line.taxAmount > 0) entry.lines.push({ account: line.taxAccount, debit: round2(line.taxAmount), credit: 0 });
      entry.total = round2(entry.total + line.amount + line.taxAmount);
    });
  });
  const entries = [...byDate.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((entry) => ({
      date: entry.date,
      kind: entry.kind,
      lines: [...entry.lines, { account: fundAccount, debit: 0, credit: entry.total }],
    }));
  const fundingDate = moment.utc(disbursementDate).format('YYYY-MM-DD');
  if (varianceAmount < 0) {
    entries.push({
      date: fundingDate,
      kind: 'VARIANCE',
      lines: [
        { account: varianceAccount, debit: round2(-varianceAmount), credit: 0 },
        { account: fundAccount, debit: 0, credit: round2(-varianceAmount) },
      ],
    });
  } else if (varianceAmount > 0) {
    entries.push({
      date: fundingDate,
      kind: 'VARIANCE',
      lines: [
        { account: fundAccount, debit: round2(varianceAmount), credit: 0 },
        { account: varianceAccount, debit: 0, credit: round2(varianceAmount) },
      ],
    });
  }
  entries.push({
    date: fundingDate,
    kind: 'FUNDING',
    lines: [
      { account: fundAccount, debit: round2(totalAmount), credit: 0 },
      { account: bankAccount, debit: 0, credit: round2(totalAmount) },
    ],
  });
  return entries;
};

module.exports = {
  round2,
  sumMoney,
  totalDenominations,
  countResult,
  pocketCountResult,
  reimbursementTotal,
  fundBalances,
  advanceDueDate,
  settlementCashDelta,
  advanceOutstanding,
  lineTax,
  splitInclusiveTax,
  reimbursementJournalLines,
  isBalanced,
  dailyRecipientDecision,
  normalizeEvidenceNumber,
  datedReimbursementJournals,
};
