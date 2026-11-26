const moment = require('moment-timezone');

const APP_TIMEZONE = 'Asia/Jakarta';
const jakartaDay = (value) => moment.tz(value, APP_TIMEZONE).startOf('day');
const daysBetween = (from, to) => jakartaDay(to).diff(jakartaDay(from), 'days');

/** Aging buckets by days past the due date (a bill not yet due is `current`). */
const AGING_BUCKETS = [
  { key: 'current', label: 'Belum jatuh tempo' },
  { key: 'days1to30', label: '1-30 hari' },
  { key: 'days31to60', label: '31-60 hari' },
  { key: 'days61to90', label: '61-90 hari' },
  { key: 'over90', label: '> 90 hari' },
];

/** Bucket of a bill that is `daysOverdue` days past its due date (0 or less: not due yet). */
const bucketOf = (daysOverdue) => {
  if (daysOverdue <= 0) return 'current';
  if (daysOverdue <= 30) return 'days1to30';
  if (daysOverdue <= 60) return 'days31to60';
  if (daysOverdue <= 90) return 'days61to90';
  return 'over90';
};

const daysUntilDue = (dueDate, asOf) => (dueDate ? daysBetween(asOf, dueDate) : null);

module.exports = { AGING_BUCKETS, APP_TIMEZONE, bucketOf, daysBetween, daysUntilDue, jakartaDay };
