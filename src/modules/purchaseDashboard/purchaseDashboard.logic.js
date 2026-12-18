/**
 * Pure logic of the purchase summary (no mongoose, unit tested): how late a waiting action is, the order of the
 * "Perlu tindakan" list, and the payables summary with aging.
 */
const { round } = require('../../utils/math');
const { AGING_BUCKETS, bucketOf, daysBetween, daysUntilDue, jakartaDay } = require('../purchaseBill/purchaseBill.aging');

const STALE_AFTER_DAYS = 7;
const ACTION_TARGET_TYPES = [
  'purchaseRequest',
  'purchaseOrder',
  'goodsReceipt',
  'purchaseBill',
  'expense',
  'paymentRequest',
  'purchasePayment',
  'purchaseReturn',
];
const severityOf = (late) => {
  if (late > STALE_AFTER_DAYS) return 'stale';
  return late > 0 ? 'warn' : 'ok';
};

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

const addDays = (date, days) => jakartaDay(date).add(days, 'days').toDate();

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
    .map(({ seq, ...item }) => ({
      ...item,
      severity: severityOf(item.late),
    }));

/** Keep the most urgent action for each document; the next action appears once the first is completed. */
const uniqueActionsByTarget = (list) => {
  const chosen = new Map();
  const targetKey = ({ target }) => `${target.type}:${target.id}`;
  list.forEach((item) => {
    const key = targetKey(item);
    const current = chosen.get(key);
    if (!current) {
      chosen.set(key, item);
      return;
    }
    const itemLate = item.late > 0;
    const currentLate = current.late > 0;
    if (itemLate !== currentLate) {
      if (itemLate) chosen.set(key, item);
      return;
    }
    if (itemLate && item.late !== current.late) {
      if (item.late > current.late) chosen.set(key, item);
      return;
    }
    const itemDue = item.due ? new Date(item.due).getTime() : Infinity;
    const currentDue = current.due ? new Date(current.due).getTime() : Infinity;
    if (itemDue < currentDue) chosen.set(key, item);
  });
  return list.filter((item) => chosen.get(targetKey(item)) === item);
};

/** Build the action list and its counters for one document type, or the entire purchase flow. */
const buildActionSummary = (items, now = new Date(), targetType) => {
  const list = uniqueActionsByTarget(
    buildActionList(items, now).filter((item) => !targetType || item.target.type === targetType)
  );
  const bySeverity = { stale: 0, warn: 0, ok: 0 };
  list.forEach(({ severity }) => {
    bySeverity[severity] += 1;
  });
  const late = bySeverity.stale + bySeverity.warn;
  return { total: list.length, late, bySeverity, oldest: late ? list[0] : null, items: list };
};

/** Match the five purchasing list dialogs to their document actions. */
const purchaseActionCounts = (items) => {
  const counts = { requests: 0, orders: 0, receipts: 0, bills: 0, payments: 0 };
  const menuByTarget = {
    purchaseRequest: 'requests',
    purchaseOrder: 'orders',
    goodsReceipt: 'receipts',
    purchaseBill: 'bills',
    paymentRequest: 'payments',
    purchasePayment: 'payments',
  };
  items.forEach((item) => {
    const menu = menuByTarget[item.target?.type];
    if (menu) counts[menu] += 1;
  });
  return counts;
};

/**
 * Payables of open bills: the total, what is overdue (and its share), and the aging buckets. Amounts are added up
 * raw and rounded at the end.
 * @param {Array<{remainingAmount: number, dueDate: Date}>} bills
 * @param {Date} now
 * @param {number} precision
 */
const payablesSummary = (bills, now = new Date(), precision = 2, vendorNames = new Map(), includeCredits = false) => {
  const buckets = Object.fromEntries(AGING_BUCKETS.map(({ key }) => [key, 0]));
  const due = {
    overdue: { amount: 0, billCount: 0 },
    dueWithin7Days: { amount: 0, billCount: 0, nearestDueDate: null },
    dueAfter7Days: { amount: 0, billCount: 0 },
  };
  const vendors = new Map();
  let total = 0;
  let billCount = 0;
  bills.forEach((bill) => {
    const remaining = bill.remainingAmount || 0;
    if (remaining === 0 || (!includeCredits && remaining < 0)) return;
    const days = daysUntilDue(bill.dueDate, now);
    let group = due.dueAfter7Days;
    if (days < 0) group = due.overdue;
    if (days !== null && days >= 0 && days <= 7) group = due.dueWithin7Days;
    group.amount += remaining;
    group.billCount += 1;
    if (group === due.dueWithin7Days && (!group.nearestDueDate || new Date(bill.dueDate) < group.nearestDueDate)) {
      group.nearestDueDate = new Date(bill.dueDate);
    }
    total += remaining;
    billCount += 1;
    buckets[bucketOf(-(days ?? 0))] += remaining;
    const id = String(bill.vendor || '');
    const row = vendors.get(id) || { vendor: { id: id || null, name: vendorNames.get(id) || '' }, amount: 0, billCount: 0 };
    row.amount += remaining;
    row.billCount += 1;
    vendors.set(id, row);
  });
  const percent = (amount) => (total > 0 ? Math.round((amount / total) * 100) : 0);
  const withShare = (row) => ({ ...row, amount: round(row.amount, precision), percent: percent(row.amount) });
  return {
    total: round(total, precision),
    overdue: round(due.overdue.amount, precision),
    overduePercent: percent(due.overdue.amount),
    billCount,
    aging: AGING_BUCKETS.map(({ key, label }) => ({ key, label, amount: round(buckets[key], precision) })),
    due: Object.fromEntries(Object.entries(due).map(([key, group]) => [key, withShare(group)])),
    vendorCount: vendors.size,
    topVendors: [...vendors.values()]
      .sort((a, b) => b.amount - a.amount || a.vendor.name.localeCompare(b.vendor.name))
      .slice(0, 5)
      .map(withShare),
  };
};

const purchaseMonthPeriods = (now) => {
  const today = jakartaDay(now);
  const currentStart = today.clone().startOf('month');
  const previousStart = currentStart.clone().subtract(1, 'month');
  return {
    current: { startDate: currentStart.toDate(), endDate: today.clone().endOf('day').toDate() },
    previousComparable: {
      startDate: previousStart.toDate(),
      endDate: previousStart.clone().date(Math.min(today.date(), previousStart.daysInMonth())).endOf('day').toDate(),
    },
    previousMonth: { startDate: previousStart.toDate(), endDate: previousStart.clone().endOf('month').toDate() },
  };
};

const purchaseMonthSummary = (bills, periods, precision) => {
  const values = Object.fromEntries(Object.entries(periods).map(([key, period]) => [key, { ...period, amount: 0 }]));
  bills.forEach((bill) => {
    const dpp = (bill.items || []).reduce(
      (total, line) =>
        total + (line.advanceCost > 0 ? 0 : line.amount - (line.discountAmount || 0) + (line.freightAmount || 0)),
      0
    );
    if (bill.transactionDate >= values.current.startDate && bill.transactionDate <= values.current.endDate) {
      values.current.amount += dpp;
    } else if (
      bill.transactionDate >= values.previousMonth.startDate &&
      bill.transactionDate <= values.previousMonth.endDate
    ) {
      values.previousMonth.amount += dpp;
      if (bill.transactionDate <= values.previousComparable.endDate) values.previousComparable.amount += dpp;
    }
  });
  return {
    ...Object.fromEntries(
      Object.entries(values).map(([key, period]) => [key, { ...period, amount: round(period.amount, precision) }])
    ),
    percentOfPreviousMonth:
      values.previousMonth.amount > 0 ? Math.round((values.current.amount / values.previousMonth.amount) * 100) : null,
  };
};

module.exports = {
  ACTION_TARGET_TYPES,
  SLA_DAYS,
  timingOf,
  buildActionList,
  buildActionSummary,
  purchaseActionCounts,
  payablesSummary,
  daysBetween,
  purchaseMonthPeriods,
  purchaseMonthSummary,
};
