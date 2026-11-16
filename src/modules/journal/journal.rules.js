/**
 * Input rules for journals entered by users (manual form, external API, CSV import).
 * Pure functions without mongoose so they can be unit tested.
 * System journals (sales, purchases, reversals) do not go through these rules.
 */

// how far ahead of today a manual journal may be dated
const MAX_FUTURE_YEARS = 1;

// largest amount per line: below 1 trillion stays exact to the cent in a JS number (safe up to ~9e13 cents)
const MAX_AMOUNT = 999999999999.99;
const MAX_AMOUNT_LABEL = 'Rp 999.999.999.999,99';

// custom transaction number typed by the user (e.g. "QA-JRNL-001"), unique per site
const REFERENCE_NUMBER_MAX_LENGTH = 50;

const MESSAGES = {
  negative: 'Nominal debit/kredit tidak boleh negatif',
  emptyLine: 'Setiap baris harus berisi nominal debit atau kredit lebih dari 0',
  bothSides: 'Satu baris hanya boleh berisi debit atau kredit, tidak keduanya',
  sameAccount: 'Jurnal harus melibatkan minimal 2 akun berbeda',
  futureDate: `Tanggal transaksi maksimal ${MAX_FUTURE_YEARS} tahun dari hari ini`,
  maxAmount: `Nominal debit/kredit maksimal ${MAX_AMOUNT_LABEL} per baris`,
  referenceNumberTaken: 'Nomor transaksi sudah digunakan',
};

const toAmount = (value) => Number(value) || 0;

/**
 * Error message for one line, or null when the line is valid:
 * amounts are not negative and exactly one side is filled.
 */
const getLineError = ({ debit, credit } = {}) => {
  const d = toAmount(debit);
  const c = toAmount(credit);
  if (d < 0 || c < 0) return MESSAGES.negative;
  if (d > MAX_AMOUNT || c > MAX_AMOUNT) return MESSAGES.maxAmount;
  if (d === 0 && c === 0) return MESSAGES.emptyLine;
  if (d > 0 && c > 0) return MESSAGES.bothSides;
  return null;
};

/** A journal whose lines all hit one account changes nothing (e.g. transfer from an account to itself). */
const hasDistinctAccounts = (lines = []) => new Set(lines.map((l) => String(l.account))).size >= 2;

/** Trimmed custom transaction number, or null when empty. */
const normalizeReferenceNumber = (value) => {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  return trimmed || null;
};

/** Last allowed transaction date (end of that day), relative to `now`. */
const getMaxTransactionDate = (now = new Date()) => {
  const max = new Date(now);
  max.setFullYear(max.getFullYear() + MAX_FUTURE_YEARS);
  max.setHours(23, 59, 59, 999);
  return max;
};

const isTransactionDateAllowed = (date, now = new Date()) => new Date(date) <= getMaxTransactionDate(now);

module.exports = {
  MAX_FUTURE_YEARS,
  MAX_AMOUNT,
  REFERENCE_NUMBER_MAX_LENGTH,
  MESSAGES,
  getLineError,
  hasDistinctAccounts,
  normalizeReferenceNumber,
  getMaxTransactionDate,
  isTransactionDateAllowed,
};
