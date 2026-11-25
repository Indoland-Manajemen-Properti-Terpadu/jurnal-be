/**
 * Period to compare the balance sheet with. Pure (no database) so it can be unit tested.
 * The balance sheet is cumulative up to the end date; the comparison is the same report up to the end date of the
 * comparison period, so only the end date of a period decides the numbers (the start date is shown in headings).
 */
const moment = require('moment');

const COMPARE = {
  NONE: 'none',
  PREVIOUS_YEAR: 'previous_year',
  PREVIOUS_PERIOD: 'previous_period',
  CUSTOM: 'custom',
};

const day = (value, edge) => moment(value)[edge === 'end' ? 'endOf' : 'startOf']('day');

const isWholeMonths = (start, end) =>
  start.isSame(start.clone().startOf('month'), 'day') && end.isSame(end.clone().endOf('month'), 'day');

/** Months of a period that starts on the 1st and ends on the last day of a month (both counted). */
const monthsOf = (start, end) => end.diff(start, 'months') + 1;

/**
 * Default start of a period: the first day of the month of the end date.
 * @param {Date|string} endDate
 * @returns {Date}
 */
const defaultStartDate = (endDate) => moment(endDate).startOf('month').toDate();

/**
 * The same period one year earlier. A period that ends on the last day of a month keeps ending on the last day of
 * that month (28 Feb 2025 -> 29 Feb 2024).
 */
const previousYear = (start, end) => {
  const lastDay = end.isSame(end.clone().endOf('month'), 'day');
  const prevEnd = end.clone().subtract(1, 'year');
  return {
    startDate: start.clone().subtract(1, 'year').toDate(),
    endDate: (lastDay ? prevEnd.endOf('month') : prevEnd).toDate(),
  };
};

/**
 * The period right before: whole months shift by the same number of months (Oct -> Sep), any other period shifts by
 * its length in days.
 */
const previousPeriod = (start, end) => {
  if (isWholeMonths(start, end)) {
    const months = monthsOf(start, end);
    const prevStart = start.clone().subtract(months, 'months');
    return {
      startDate: prevStart.toDate(),
      endDate: prevStart
        .clone()
        .add(months - 1, 'months')
        .endOf('month')
        .toDate(),
    };
  }
  const length = end.clone().startOf('day').diff(start.clone().startOf('day'), 'days') + 1;
  const prevEnd = start.clone().subtract(1, 'day').endOf('day');
  return {
    startDate: prevEnd
      .clone()
      .subtract(length - 1, 'days')
      .startOf('day')
      .toDate(),
    endDate: prevEnd.toDate(),
  };
};

/**
 * @param {Object} params
 * @param {string} [params.mode] one of COMPARE, default none
 * @param {Date|string} params.startDate start of the reported period
 * @param {Date|string} params.endDate end of the reported period
 * @param {Date|string} [params.compareStartDate] start of the custom period
 * @param {Date|string} [params.compareEndDate] end of the custom period
 * @returns {{mode: string, startDate: Date, endDate: Date}|null} null when there is nothing to compare with
 * @throws {Error} the custom period is incomplete or ends before it starts
 */
const resolveComparison = ({ mode = COMPARE.NONE, startDate, endDate, compareStartDate, compareEndDate } = {}) => {
  if (!mode || mode === COMPARE.NONE) return null;
  const start = day(startDate, 'start');
  const end = day(endDate, 'end');

  if (mode === COMPARE.PREVIOUS_YEAR) return { mode, ...previousYear(start, end) };
  if (mode === COMPARE.PREVIOUS_PERIOD) return { mode, ...previousPeriod(start, end) };
  if (mode === COMPARE.CUSTOM) {
    if (!compareStartDate || !compareEndDate)
      throw new Error('compareStartDate dan compareEndDate wajib diisi untuk bandingkan tanggal lain');
    if (day(compareEndDate, 'end').isBefore(day(compareStartDate, 'start'))) {
      throw new Error('compareEndDate tidak boleh lebih awal dari compareStartDate');
    }
    return { mode, startDate: day(compareStartDate, 'start').toDate(), endDate: day(compareEndDate, 'end').toDate() };
  }
  throw new Error(`Mode bandingkan tidak dikenal: ${mode}`);
};

module.exports = { COMPARE, resolveComparison, defaultStartDate };
