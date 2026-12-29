/**
 * Filter and paging shared by the period reports (profit & loss, trial balance): the period presets of the report
 * screens (This Month, Last Month, This Quarter, This Year, Custom), the query rules and the paging of rows.
 */
const moment = require('moment');
const Joi = require('joi').extend(require('@joi/date'));
const { objectId } = require('../validations/custom.validation');
const { query: tagQuery } = require('./reportTags');

const PERIOD = {
  THIS_MONTH: 'this_month',
  LAST_MONTH: 'last_month',
  THIS_QUARTER: 'this_quarter',
  THIS_YEAR: 'this_year',
  CUSTOM: 'custom',
};

/**
 * Dates of a period filter.
 * @param {string} period one of PERIOD
 * @param {Object} [options]
 * @param {Date|string} [options.startDate] used by `custom`
 * @param {Date|string} [options.endDate] used by `custom`
 * @param {Date} [options.now]
 * @returns {{startDate: Date, endDate: Date}}
 */
const resolvePeriod = (period, { startDate, endDate, now = new Date() } = {}) => {
  const range = (unit, offset = 0) => {
    const base = moment(now).add(offset, unit);
    return { startDate: base.clone().startOf(unit).toDate(), endDate: base.clone().endOf(unit).toDate() };
  };
  switch (period) {
    case PERIOD.THIS_MONTH:
      return range('month');
    case PERIOD.LAST_MONTH:
      return range('month', -1);
    case PERIOD.THIS_QUARTER:
      return range('quarter');
    case PERIOD.THIS_YEAR:
      return range('year');
    default:
      return { startDate: moment(startDate).startOf('day').toDate(), endDate: moment(endDate).endOf('day').toDate() };
  }
};

/**
 * @param {Array} rows
 * @param {number} [page=1]
 * @param {number} [limit] omitted = everything on one page (exports)
 * @returns {{items: Array, pagination: {page: number, limit: number, totalRows: number, totalPages: number}}}
 */
const paginateRows = (rows, page = 1, limit = null) => {
  const totalRows = rows.length;
  if (!limit) return { items: rows, pagination: { page: 1, limit: totalRows, totalRows, totalPages: 1 } };
  return {
    items: rows.slice((page - 1) * limit, page * limit),
    pagination: { page, limit, totalRows, totalPages: Math.max(1, Math.ceil(totalRows / limit)) },
  };
};

// same filter as the general ledger, plus the period presets
const reportFilterQuery = {
  ...tagQuery,
  period: Joi.string()
    .valid(...Object.values(PERIOD))
    .default(PERIOD.CUSTOM),
  // dates are only used (and then required) for the custom period
  startDate: Joi.date().format('YYYY-MM-DD').when('period', { is: PERIOD.CUSTOM, then: Joi.required() }),
  endDate: Joi.date()
    .format('YYYY-MM-DD')
    .when('period', { is: PERIOD.CUSTOM, then: Joi.date().min(Joi.ref('startDate')).required() }),
  accountIds: Joi.alternatives()
    .try(Joi.array().items(Joi.string().custom(objectId)), Joi.string().custom(objectId))
    .optional(),
};

const pad = (n) => String(n).padStart(2, '0');
/** DD/MM/YYYY in server local time (the dates of the query are parsed in local time) */
const formatDay = (date) => {
  const d = new Date(date);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};

/**
 * Same limit as the general ledger: the end date may be at most one year after the start date.
 * @param {Date|string} startDate
 * @param {Date|string} endDate
 * @returns {string|null} message that names the latest allowed end date, or null when the range is allowed
 */
const getRangeError = (startDate, endDate) => {
  if (!startDate || !endDate) return null;
  const oneYearLater = new Date(startDate);
  oneYearLater.setFullYear(oneYearLater.getFullYear() + 1);
  if (new Date(endDate) <= oneYearLater) return null;
  return `Rentang tanggal maksimal 1 tahun: ${formatDay(startDate)} - ${formatDay(
    endDate
  )} terlalu panjang. Untuk tanggal mulai ${formatDay(startDate)}, tanggal akhir paling lambat ${formatDay(oneYearLater)}.`;
};

const maxOneYear = (value, helpers) => {
  const error = getRangeError(value.startDate, value.endDate);
  return error ? helpers.message(error) : value;
};

/** @returns {string[]|undefined} `accountIds` of a query as an array */
const accountIdsOf = (query) => (query.accountIds ? [].concat(query.accountIds) : undefined);

module.exports = {
  PERIOD,
  resolvePeriod,
  paginateRows,
  reportFilterQuery,
  maxOneYear,
  getRangeError,
  formatDay,
  accountIdsOf,
};
