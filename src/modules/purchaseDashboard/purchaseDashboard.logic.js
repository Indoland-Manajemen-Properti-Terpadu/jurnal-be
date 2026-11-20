/**
 * Pure logic of the purchase summary (no mongoose, unit tested): how late a waiting action is, the order of the
 * "Perlu tindakan" list, and the payables summary with aging.
 */
const { round } = require('../../utils/math');
const { AGING_BUCKETS, bucketOf } = require('../purchaseBill/purchaseBill.aging');

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days an action may wait before it is late (the reasonable limit of each step). */
const SLA_DAYS = {
  verify: 14,
  route: 7,
  quotes: 14,
  approve: 7,
  po: 3,
  send: 3,
  bapp: 5,
  invoice: 7,
  prDp: 5,
  prApprove: 5,
  pv: 2,
  pay: 3,
  returned: 7,
  draft: 14,
};

const startOfDay = (value) => {
  const d = new Date(value);
  d.setHours(0, 0, 0, 0);
  return d;
};
const daysBetween = (from, to) => Math.floor((startOfDay(to) - startOfDay(from)) / DAY_MS);
const addDays = (date, days) => new Date(startOfDay(date).getTime() + days * DAY_MS);

/**
 * When an action is due and how late it is. The due date is the one given (a due date or expected date), else
 * `since` plus the step's limit. `late` is the days past the due date (0 or less: not late).
 * @param {Object} item - `{ since, limit, due }`
 * @param {Date} now
 * @returns {{ waiting: number|null, late: number, due: Date|null }}
 */
const timingOf = ({ since, limit, due }, now = new Date()) => {
  const dueDate = due || (since && limit !== undefined && limit !== null ? addDays(since, limit) : null);
  if (!dueDate) return { waiting: since ? daysBetween(since, now) : null, late: 0, due: null };
  return { waiting: since ? daysBetween(since, now) : null, late: daysBetween(dueDate, now), due: dueDate };
};

/**
 * The action list: each item with its timing, the late ones first (the latest at the top), then the others in the
 * order they were added.
 * @param {Array<Object>} items - `{ key, title, subtitle, cta, target, since, limit, due }`
 * @returns {Array<Object>}
 */
const buildActionList = (items, now = new Date()) =>
  items
    .map((item, seq) => ({ ...item, ...timingOf(item, now), seq }))
    .sort((a, b) => {
      const lateA = a.late > 0;
      const lateB = b.late > 0;
      if (lateA !== lateB) return lateA ? -1 : 1;
      if (lateA && lateB && a.late !== b.late) return b.late - a.late;
      return a.seq - b.seq;
    })
    .map(({ seq, ...item }) => item);

/**
 * Payables of open bills: the total, what is overdue (and its share), and the aging buckets. Amounts are added up
 * raw and rounded at the end.
 * @param {Array<{remainingAmount: number, dueDate: Date}>} bills
 * @param {Date} now
 * @param {number} precision
 */
const payablesSummary = (bills, now = new Date(), precision = 2) => {
  const buckets = Object.fromEntries(AGING_BUCKETS.map(({ key }) => [key, 0]));
  let total = 0;
  let overdue = 0;
  bills.forEach((bill) => {
    const remaining = bill.remainingAmount || 0;
    if (remaining <= 0) return;
    const late = daysBetween(bill.dueDate, now);
    total += remaining;
    if (late > 0) overdue += remaining;
    buckets[bucketOf(late)] += remaining;
  });
  return {
    total: round(total, precision),
    overdue: round(overdue, precision),
    overduePercent: total > 0 ? Math.round((overdue / total) * 100) : 0,
    billCount: bills.filter((b) => (b.remainingAmount || 0) > 0).length,
    aging: AGING_BUCKETS.map(({ key, label }) => ({ key, label, amount: round(buckets[key], precision) })),
  };
};

module.exports = { SLA_DAYS, timingOf, buildActionList, payablesSummary, daysBetween };
