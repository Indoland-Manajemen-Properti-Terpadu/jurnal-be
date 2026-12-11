const moment = require('moment-timezone');
const { AGING_BUCKETS, APP_TIMEZONE, bucketOf } = require('../purchaseBill/purchaseBill.aging');

const DAY_MS = 24 * 60 * 60 * 1000;
const RECEIVABLE_BUCKETS = AGING_BUCKETS.map(({ key, label }) => ({ key, label }));

/** Interpret date-only inputs as Jakarta calendar days, regardless of the server's timezone. */
const dateBounds = (asOf) => {
  const day = asOf ? moment.tz(asOf, 'YYYY-MM-DD', true, APP_TIMEZONE) : moment.tz(new Date(), APP_TIMEZONE);
  if (!day.isValid()) throw new Error('Tanggal pemeriksaan tidak valid');
  const start = day.clone().startOf('day');
  return {
    asOf: start.format('YYYY-MM-DD'),
    start: start.toDate(),
    end: start.clone().endOf('day').toDate(),
    dueInSevenDaysEnd: start.clone().add(7, 'days').endOf('day').toDate(),
  };
};

/** Whole calendar days past due, calculated in the business timezone. */
const daysPastDue = (dueDate, asOf) => {
  if (!dueDate) return 0;
  const today = moment.tz(asOf, APP_TIMEZONE).startOf('day');
  const due = moment.tz(dueDate, APP_TIMEZONE).startOf('day');
  return Math.max(0, today.diff(due, 'days'));
};

const agingBucketOf = (dueDate, asOf) => bucketOf(daysPastDue(dueDate, asOf));

const emptyAging = () => Object.fromEntries(RECEIVABLE_BUCKETS.map(({ key }) => [key, { amount: 0, count: 0 }]));

/** Late fees are included in Sale.finalAmount; only customer overpayments sit outside receivables. */
const receivablePaymentAmountExpression = () => ({
  $max: [0, { $subtract: ['$amount', { $ifNull: ['$overpaymentAmount', 0] }] }],
});

/** Round all totals only after raw amounts have been added. */
const roundAging = (aging, roundMoney) =>
  Object.fromEntries(
    RECEIVABLE_BUCKETS.map(({ key }) => [key, { amount: roundMoney(aging[key].amount), count: aging[key].count }])
  );

const escapeRegex = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const csvCell = (value) => {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
};

const toCsv = (headers, rows) => [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');

module.exports = {
  DAY_MS,
  RECEIVABLE_BUCKETS,
  dateBounds,
  daysPastDue,
  agingBucketOf,
  emptyAging,
  receivablePaymentAmountExpression,
  roundAging,
  escapeRegex,
  toCsv,
};
