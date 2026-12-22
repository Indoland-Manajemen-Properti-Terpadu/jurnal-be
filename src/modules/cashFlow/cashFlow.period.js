const moment = require('moment');
const { resolvePeriod, getRangeError } = require('../../utils/reportFilter');

const units = { this_month: 'month', last_month: 'month', this_quarter: 'quarter', this_year: 'year', last_year: 'year' };
const splits = {
  monthly: { unit: 'month', count: 6, limit: 12, label: 'bulan', format: 'YYYY-MM' },
  yearly: { unit: 'year', count: 3, limit: 5, label: 'tahun', format: 'YYYY' },
};
const range = (start, end) => ({
  startDate: moment(start).startOf('day').toDate(),
  endDate: moment(end).endOf('day').toDate(),
});

/** Resolve inclusive calendar dates once for the statement, comparisons and exports. */
const resolveCashPeriods = (query, now = new Date()) => {
  const { comparison, startDate, endDate, startMonth, endMonth, startYear, endYear } = query;
  const split = splits[comparison];
  let period = query.period || (startDate ? 'custom' : 'this_month');
  let current;
  if (split && (startMonth || startYear || (!startDate && !query.period))) {
    const { unit, count, format } = split;
    const start = startMonth || startYear;
    const end = endMonth || endYear;
    const from = start ? moment(String(start), format, true) : moment(now).subtract(count - 1, unit);
    const to = end ? moment(String(end), format, true) : moment(now);
    current = range(from.startOf(unit), to.isSame(now, unit) ? now : to.endOf(unit));
    period = 'custom';
  } else if (period === 'last_year') {
    const last = moment(now).subtract(1, 'year');
    current = range(last.clone().startOf('year'), last.endOf('year'));
  } else {
    current = resolvePeriod(period, { startDate, endDate, now });
    if (period.startsWith('this_')) current.endDate = moment(now).endOf('day').toDate();
  }
  const from = moment(current.startDate);
  const to = moment(current.endDate);
  let compare;
  if (comparison === 'custom') compare = range(query.compareStartDate, query.compareEndDate);
  if (comparison === 'previous_year') compare = range(from.subtract(1, 'year'), to.subtract(1, 'year'));
  if (comparison === 'previous_period') {
    const unit = units[period];
    if (!unit) {
      const days = to.diff(from, 'days') + 1;
      compare = range(from.clone().subtract(days, 'days'), from.subtract(1, 'day'));
    } else {
      const previous = from.subtract(1, unit);
      compare = range(previous, period.startsWith('last_') ? previous.clone().endOf(unit) : to.subtract(1, unit));
    }
  }
  return { period, current, compare };
};

const validatePeriods = (query, helpers) => {
  const { comparison, startDate, endDate, period, startYear, startMonth, compareStartDate, compareEndDate } = query;
  const split = splits[comparison];
  if (
    (startYear && comparison !== 'yearly') ||
    (startMonth && comparison !== 'monthly') ||
    ((startMonth || startYear) && (startDate || period)) ||
    (compareStartDate && comparison !== 'custom')
  )
    return helpers.message('Filter tanggal tidak sesuai dengan jenis perbandingan');
  if (comparison === 'custom' && !compareStartDate) return helpers.message('Tanggal pembanding wajib diisi');
  if (period === 'custom' && !startDate) return helpers.message('Tanggal awal dan akhir wajib diisi');
  if (split) {
    const { current } = resolveCashPeriods(query);
    const span = moment(current.endDate).startOf(split.unit).diff(moment(current.startDate).startOf(split.unit), split.unit);
    if (span < 0 || span >= split.limit)
      return helpers.message(`Rentang harus berurutan dan maksimal ${split.limit} ${split.label}`);
  }
  const error = (!split && getRangeError(startDate, endDate)) || getRangeError(compareStartDate, compareEndDate);
  return error ? helpers.message(error) : query;
};

module.exports = { resolveCashPeriods, validatePeriods };
