const moment = require('moment-timezone');

const APP_TIMEZONE = 'Asia/Jakarta';

/**
 * Start and end of the Jakarta calendar month that holds `now`: "received this month" on the incoming payments page.
 * Payment dates are stored as midnight UTC of the day, which falls inside the same Jakarta month.
 * @param {Date} [now]
 * @returns {{start: Date, end: Date}}
 */
const jakartaMonthRange = (now = new Date()) => {
  const month = moment.tz(now, APP_TIMEZONE);
  return { start: month.clone().startOf('month').toDate(), end: month.clone().endOf('month').toDate() };
};

module.exports = { jakartaMonthRange };
