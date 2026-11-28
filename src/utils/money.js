/**
 * Money amounts of reports, exports and API responses at the decimal precision of the site (Settings > General >
 * `decimalPrecision`, 0-4 digits). Pure (no database) so it can be unit tested; read the precision once per request
 * with `settingService.getDecimalPrecision(site)` and pass it down.
 * Sum the raw amounts and round the result: rounding every row first makes the total drift.
 */
const DEFAULT_PRECISION = 2;
const MAX_PRECISION = 4;

/** @returns {number} the precision as an integer 0..4, the default (2) when not set or invalid */
const normalizePrecision = (precision) => {
  if (precision === null || precision === undefined || precision === '') return DEFAULT_PRECISION;
  const n = Number(precision);
  return Number.isInteger(n) && n >= 0 && n <= MAX_PRECISION ? n : DEFAULT_PRECISION;
};

/**
 * Round half away from zero (1.005 → 1.01, -1.005 → -1.01). `toPrecision(15)` drops the float noise of the scaling
 * (1.005 * 100 = 100.49999999999999).
 * @param {number} value
 * @param {number} [precision=2]
 * @returns {number} never -0
 */
const roundMoney = (value, precision = DEFAULT_PRECISION) => {
  const n = Number(value) || 0;
  const factor = 10 ** normalizePrecision(precision);
  const rounded = (Math.sign(n) * Math.round(Number((Math.abs(n) * factor).toPrecision(15)))) / factor;
  return rounded === 0 ? 0 : rounded;
};

/** @returns {Object} the object with every value rounded (for a flat object of amounts, e.g. a summary) */
const roundAll = (amounts, precision) =>
  Object.fromEntries(Object.entries(amounts).map(([key, value]) => [key, roundMoney(value, precision)]));

/** @returns {string} the amount as shown in a PDF / print: `1.459.200,57` for precision 2 */
const formatMoney = (value, precision = DEFAULT_PRECISION) => {
  const digits = normalizePrecision(precision);
  return roundMoney(value, digits).toLocaleString('id-ID', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
};

const NEGATIVE_FORMAT = { PARENTHESES: 'parentheses', MINUS: 'minus' };

/** @returns {string} `minus` or `parentheses` (default when not set or invalid) */
const normalizeNegativeFormat = (format) =>
  format === NEGATIVE_FORMAT.MINUS ? NEGATIVE_FORMAT.MINUS : NEGATIVE_FORMAT.PARENTHESES;

/**
 * An amount with its sign as the site wants it (Settings > General > `negativeNumberFormat`): `(1.459.200,57)` or
 * `-1.459.200,57`. A positive amount and zero are shown plain; a negative amount that rounds to zero shows as zero.
 * @returns {string}
 */
const formatSignedMoney = (value, precision = DEFAULT_PRECISION, negativeFormat) => {
  const amount = roundMoney(value, precision);
  if (amount >= 0) return formatMoney(amount, precision);
  const text = formatMoney(-amount, precision);
  return normalizeNegativeFormat(negativeFormat) === NEGATIVE_FORMAT.MINUS ? `-${text}` : `(${text})`;
};

/** @returns {string} Excel number format of the precision: `#,##0` or `#,##0.00` */
const excelMoneyFormat = (precision = DEFAULT_PRECISION) => {
  const digits = normalizePrecision(precision);
  return digits ? `#,##0.${'0'.repeat(digits)}` : '#,##0';
};

/** @returns {string} Excel format with the sign of the site: negative in red, zero as a dash */
const excelSignedMoneyFormat = (precision = DEFAULT_PRECISION, negativeFormat) => {
  const base = excelMoneyFormat(precision);
  const negative = normalizeNegativeFormat(negativeFormat) === NEGATIVE_FORMAT.MINUS ? `-${base}` : `(${base})`;
  return `${base};[Red]${negative};"-"`;
};

/**
 * Give every number cell of a SheetJS worksheet the money format of the precision, and the sign of the site when
 * `negativeFormat` is given (`#,##0.00;(#,##0.00)` or `#,##0.00;-#,##0.00`). Report sheets hold no other numbers
 * (account numbers and dates are text).
 * @returns {Object} the worksheet
 */
const formatSheetMoney = (ws, precision, negativeFormat) => {
  const base = excelMoneyFormat(precision);
  const format =
    negativeFormat === undefined
      ? base
      : `${base};${normalizeNegativeFormat(negativeFormat) === NEGATIVE_FORMAT.MINUS ? '-' : ''}${
          normalizeNegativeFormat(negativeFormat) === NEGATIVE_FORMAT.MINUS ? base : `(${base})`
        }`;
  Object.keys(ws)
    .filter((ref) => ref[0] !== '!' && ws[ref].t === 'n')
    .forEach((ref) => {
      // eslint-disable-next-line no-param-reassign
      ws[ref].z = format;
    });
  return ws;
};

module.exports = {
  DEFAULT_PRECISION,
  MAX_PRECISION,
  normalizePrecision,
  roundMoney,
  roundAll,
  formatMoney,
  NEGATIVE_FORMAT,
  normalizeNegativeFormat,
  formatSignedMoney,
  excelMoneyFormat,
  excelSignedMoneyFormat,
  formatSheetMoney,
};
