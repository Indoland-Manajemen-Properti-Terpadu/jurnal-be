/**
 * Pure retention (retensi) of a purchase order (no mongoose, unit tested).
 *
 * A single bill or each termin bill holds back retention (Cr Hutang Retensi). When the final bill is paid the order
 * is in its maintenance period (masa pemeliharaan). After the maintenance months a
 * release document (pelepasan retensi) pays the retention out; the PPh of the retention is withheld then, at the same
 * rate as on the original bills. The PPN is not billed again, it was part of those bills.
 *
 *   purchase bill PPh = rate x (DPP - retention)
 *   release       Dr Hutang Retensi  /  Cr Hutang PPh + Hutang Usaha (retention - PPh)
 */
const { round } = require('../../utils/math');
const { MAINTENANCE_UNIT } = require('../paymentTerm/paymentTerm.constant');

const DAY_MS = 86400000;
/** The reminder for the final handover (BAST) comes this many days before the maintenance period ends. */
const REMINDER_DAYS = 30;

/** What the retention of an order is doing. */
const RETENTION_STATE = {
  // nothing held (no retention, or no termin billed yet)
  NONE: 'NONE',
  // held while the termin are still being billed and paid
  HELD: 'HELD',
  // every termin is paid: the maintenance period runs
  MAINTENANCE: 'MAINTENANCE',
  // the maintenance period is over, the retention may be released
  RELEASABLE: 'RELEASABLE',
  // a release document is waiting to be paid
  RELEASING: 'RELEASING',
  // released and paid
  RELEASED: 'RELEASED',
};

const RETENTION_STATE_LABEL = {
  [RETENTION_STATE.NONE]: 'Tidak ada retensi',
  [RETENTION_STATE.HELD]: 'Retensi ditahan',
  [RETENTION_STATE.MAINTENANCE]: 'Masa pemeliharaan',
  [RETENTION_STATE.RELEASABLE]: 'Siap dilepas',
  [RETENTION_STATE.RELEASING]: 'Pelepasan menunggu pembayaran',
  [RETENTION_STATE.RELEASED]: 'Retensi dilepas',
};

const addMonths = (date, months) => {
  const d = new Date(date);
  const result = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, d.getUTCDate()));
  // 31 Jan + 1 month: stay in the target month
  if (result.getUTCDate() !== d.getUTCDate()) result.setUTCDate(0);
  return result;
};

const startOfDay = (date) => {
  const d = new Date(date);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};

/** First day the retention may be released after the agreed maintenance duration. */
const releasableFromOf = (paidAt, duration, unit = MAINTENANCE_UNIT.MONTH) => {
  if (!paidAt) return null;
  const amount = Number(duration) || 0;
  if (unit === MAINTENANCE_UNIT.DAY) return new Date(new Date(paidAt).getTime() + amount * DAY_MS);
  return addMonths(paidAt, unit === MAINTENANCE_UNIT.YEAR ? amount * 12 : amount);
};

/** The day the reminder for the final handover (BAST) is due. */
const reminderDateOf = (releasableFrom) =>
  releasableFrom ? new Date(startOfDay(releasableFrom).getTime() - REMINDER_DAYS * DAY_MS) : null;

/** Whole days from `today` to `date` (negative when past). */
const daysUntil = (date, today = new Date()) =>
  date ? Math.round((startOfDay(date).getTime() - startOfDay(today).getTime()) / DAY_MS) : null;

/**
 * PPh rate the retention is released at: what the termin bills withheld, in percent of their base (DPP less retention).
 * @param {number} withheld - PPh of the termin bills
 * @param {number} base - sum of their withholding bases
 * @returns {number} percent, 0 when nothing was withheld
 */
const withholdingRateOf = (withheld, base) => (base > 0 && withheld > 0 ? (withheld / base) * 100 : 0);

/**
 * Amounts of a release document.
 * @param {Object} data
 * @param {number} data.amount - retention released
 * @param {number} data.withholdingPercent - PPh rate in percent
 * @param {number} [precision=2]
 * @returns {{amount: number, withholdingAmount: number, finalAmount: number}}
 */
const releaseAmounts = ({ amount, withholdingPercent }, precision = 2) => {
  const released = round(Number(amount) || 0, precision);
  const withholdingAmount = Math.min(round((released * (Number(withholdingPercent) || 0)) / 100, precision), released);
  return { amount: released, withholdingAmount, finalAmount: round(released - withholdingAmount, precision) };
};

/**
 * Journal lines of a release document. Pure function: accounts are already resolved.
 *   Dr Hutang Retensi            retention released
 *     Cr Hutang PPh              PPh withheld from it
 *     Cr Hutang Usaha            what is paid to the vendor
 * @throws {Error} when an account is missing
 */
const buildReleaseJournalLines = ({
  amount,
  withholdingAmount,
  finalAmount,
  accounts,
  description,
  taxWithholdings = [],
  legacyWithholdingAmount,
}) => {
  const missing = (what) => {
    throw new Error(`Akun ${what} belum ditentukan`);
  };
  if (!accounts.retention) missing('hutang retensi');
  if (!accounts.payable) missing('hutang usaha');
  const legacy = legacyWithholdingAmount === undefined ? withholdingAmount : legacyWithholdingAmount;
  if (legacy > 0 && !accounts.withholding) missing('hutang PPh');
  const lines = [
    { account: accounts.retention, description, debit: amount, credit: 0 },
    ...(legacy > 0 ? [{ account: accounts.withholding, description, debit: 0, credit: legacy }] : []),
    ...taxWithholdings.map((tax) => {
      if (!tax.account) missing('pajak retensi');
      return { account: tax.account, description, debit: 0, credit: tax.amount };
    }),
    { account: accounts.payable, description, debit: 0, credit: finalAmount },
  ].filter((l) => l.debit > 0 || l.credit > 0);
  const debit = lines.reduce((sum, l) => sum + l.debit, 0);
  const credit = lines.reduce((sum, l) => sum + l.credit, 0);
  if (Math.round(debit * 100) !== Math.round(credit * 100)) throw new Error('Jurnal pelepasan retensi tidak seimbang');
  return lines;
};

/** Retention still held for an order: held by verified termin bills less what verified releases paid out. */
const balanceOf = (retention) => round(Math.max(0, (retention.heldAmount || 0) - (retention.releasedAmount || 0)), 4);

/**
 * Where the retention of an order stands.
 * @param {Object} retention - the order's `retention`
 * @param {Object} [context]
 * @param {boolean} [context.terminPaid] - every termin bill is paid (the order is past its last termin)
 * @param {boolean} [context.releasePending] - a release document exists and is not paid yet
 * @param {Date} [context.today]
 * @returns {{state: string, label: string, balance: number, releasableFrom: Date|null, reminderDate: Date|null,
 *   daysLeft: number|null}}
 */
const retentionStateOf = (retention, { terminPaid = false, releasePending = false, today = new Date() } = {}) => {
  const base = { balance: 0, releasableFrom: null, reminderDate: null, daysLeft: null };
  const result = (state, extra = {}) => ({ state, label: RETENTION_STATE_LABEL[state], ...base, ...extra });
  if (!retention || !(retention.totalAmount > 0)) return result(RETENTION_STATE.NONE);
  const balance = balanceOf(retention);
  const released = (retention.releasedAmount || 0) > 0 && balance <= 0;
  if (released && !releasePending) return result(RETENTION_STATE.RELEASED, { balance });
  if (balance <= 0 && !releasePending) return result(RETENTION_STATE.NONE);
  if (!terminPaid || !retention.maintenanceFrom) return result(RETENTION_STATE.HELD, { balance });
  const releasableFrom = releasableFromOf(
    retention.maintenanceFrom,
    retention.maintenanceDuration == null ? retention.maintenanceMonths : retention.maintenanceDuration,
    retention.maintenanceUnit || MAINTENANCE_UNIT.MONTH
  );
  const extra = {
    balance,
    releasableFrom,
    reminderDate: reminderDateOf(releasableFrom),
    daysLeft: daysUntil(releasableFrom, today),
  };
  if (releasePending) return result(RETENTION_STATE.RELEASING, extra);
  return result(extra.daysLeft <= 0 ? RETENTION_STATE.RELEASABLE : RETENTION_STATE.MAINTENANCE, extra);
};

/**
 * Whether a release dated `releaseDate` is allowed: not before the maintenance period is over.
 * @returns {string|null} what is wrong, null when allowed
 */
const releaseDateError = (releasableFrom, releaseDate) => {
  if (!releasableFrom) return 'Masa pemeliharaan belum mulai: faktur terakhir belum lunas';
  if (startOfDay(releaseDate).getTime() < startOfDay(releasableFrom).getTime()) {
    return `Retensi baru bisa dilepas mulai ${startOfDay(releasableFrom)
      .toISOString()
      .slice(0, 10)} (masa pemeliharaan belum selesai)`;
  }
  return null;
};

module.exports = {
  REMINDER_DAYS,
  RETENTION_STATE,
  RETENTION_STATE_LABEL,
  releasableFromOf,
  reminderDateOf,
  daysUntil,
  withholdingRateOf,
  releaseAmounts,
  buildReleaseJournalLines,
  balanceOf,
  retentionStateOf,
  releaseDateError,
};
