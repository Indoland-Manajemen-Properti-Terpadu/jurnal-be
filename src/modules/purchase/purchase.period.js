const moment = require('moment-timezone');
const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');

const TIMEZONE = 'Asia/Jakarta';
const PERIODS = ['this_month', 'last_month', 'this_quarter', 'this_year', 'last_year', 'custom', 'all'];
const day = (value) => moment.tz(value instanceof Date ? value.toISOString().slice(0, 10) : value, TIMEZONE);

/** Resolve document dates once, including future dates through the end of the chosen calendar period. */
const resolvePeriod = (query = {}, now = new Date()) => {
  const selected = query.period || (query.startDate || query.endDate ? 'custom' : 'this_month');
  if (!PERIODS.includes(selected)) throw new ApiError(httpStatus.BAD_REQUEST, 'Periode tidak valid');
  if (String(query.search || '').trim()) {
    return {
      selected,
      mode: 'all',
      startDate: null,
      endDate: null,
      searchAllDates: true,
      label: 'Semua tanggal (pencarian)',
    };
  }
  if (selected === 'all')
    return { selected, mode: 'all', startDate: null, endDate: null, searchAllDates: false, label: 'Semua tanggal' };
  let start = moment(now).tz(TIMEZONE);
  let end;
  if (selected === 'custom') {
    start = query.startDate ? day(query.startDate).startOf('day') : null;
    end = query.endDate ? day(query.endDate).endOf('day') : null;
    if (!start && !end) throw new ApiError(httpStatus.BAD_REQUEST, 'Isi dari atau sampai tanggal');
  } else {
    let unit = 'month';
    if (selected === 'this_quarter') unit = 'quarter';
    if (selected.includes('year')) unit = 'year';
    if (selected.startsWith('last_')) start.subtract(1, unit);
    end = start.clone().endOf(unit);
    start.startOf(unit);
  }
  if ((start && !start.isValid()) || (end && !end.isValid()) || (start && end && start.isAfter(end))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Rentang tanggal tidak valid');
  }
  const startDate = start ? start.format('YYYY-MM-DD') : null;
  const endDate = end ? end.format('YYYY-MM-DD') : null;
  return {
    selected,
    mode: selected,
    startDate,
    endDate,
    searchAllDates: false,
    label: `${startDate || 'Awal'} s.d. ${endDate || 'Akhir'}`,
  };
};

/** Mongo filter used by lists, counters and exports; text searches retain every non-date restriction. */
const periodFilter = (query = {}, now) => {
  const period = resolvePeriod(query, now);
  if (period.mode === 'all') return {};
  return {
    transactionDate: {
      ...(period.startDate ? { $gte: day(period.startDate).startOf('day').toDate() } : {}),
      ...(period.endDate ? { $lte: day(period.endDate).endOf('day').toDate() } : {}),
    },
  };
};

const inPeriod = (value, period) => {
  if (period.mode === 'all') return true;
  if (!value) return false;
  const date = moment(value).tz(TIMEZONE).format('YYYY-MM-DD');
  return (!period.startDate || date >= period.startDate) && (!period.endDate || date <= period.endDate);
};

module.exports = { PERIODS, resolvePeriod, periodFilter, inPeriod };
