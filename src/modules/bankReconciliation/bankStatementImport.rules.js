/**
 * Validasi baris impor rekening koran (murni, tanpa mongoose) supaya preview dan confirm
 * memakai aturan yang sama dan bisa diuji unit.
 *
 * Panduan impor: TransactionDate dd/mm/yyyy, Received/Spent angka >= 0 tanpa pemisah ribuan
 * (titik hanya untuk desimal), tepat satu sisi > 0, Description wajib diisi (maks 999 karakter).
 */
const moment = require('moment');

const IMPORT_DATE_FORMATS = ['DD/MM/YYYY', 'D/M/YYYY'];
const IMPORT_ALLOWED_FIELDS = ['TransactionDate', 'Received', 'Spent', 'Description'];
const DESCRIPTION_MAX_LENGTH = 999;

// eslint-disable-next-line security/detect-unsafe-regex -- tanpa quantifier bersarang yang ambigu
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

const isBlank = (value) => value === null || value === undefined || String(value).trim() === '';

/** Tanggal impor hanya dd/mm/yyyy (strict). Mengembalikan Date awal hari atau null. */
const parseImportDate = (value) => {
  if (isBlank(value) || typeof value !== 'string') return null;
  const parsed = moment(value.trim(), IMPORT_DATE_FORMATS, true);
  return parsed.isValid() ? parsed.startOf('day').toDate() : null;
};

/**
 * Angka impor: number atau string angka polos ("10000", "10000.50").
 * Mengembalikan { value, error } dengan error berupa kode: 'required' | 'format' | 'negative'.
 */
const parseImportAmount = (raw) => {
  if (isBlank(raw)) return { value: null, error: 'required' };

  let value;
  if (typeof raw === 'number') {
    value = raw;
  } else {
    const text = String(raw).trim();
    if (!PLAIN_NUMBER.test(text)) return { value: null, error: 'format' };
    value = Number(text);
  }

  if (!Number.isFinite(value)) return { value: null, error: 'format' };
  if (value < 0) return { value, error: 'negative' };
  return { value, error: null };
};

const AMOUNT_MESSAGES = {
  required: (field) => `${field} wajib diisi (isi 0 jika tidak ada)`,
  format: (field) => `${field} harus berupa angka tanpa pemisah ribuan (gunakan titik untuk desimal)`,
  negative: (field) => `${field} tidak boleh negatif. Isi nominal keluar di kolom Spent dan nominal masuk di kolom Received`,
};

const validateImportRow = (row) => {
  const source = row || {};
  const errors = [];

  const unexpectedFields = Object.keys(source).filter((key) => !IMPORT_ALLOWED_FIELDS.includes(key));

  const date = parseImportDate(source.TransactionDate);
  const isDateValid = date !== null;
  if (!isDateValid) {
    errors.push(
      isBlank(source.TransactionDate)
        ? 'TransactionDate wajib diisi dengan format dd/mm/yyyy'
        : 'TransactionDate harus tanggal yang valid dengan format dd/mm/yyyy'
    );
  }

  const received = parseImportAmount(source.Received);
  const spent = parseImportAmount(source.Spent);
  if (received.error) errors.push(AMOUNT_MESSAGES[received.error]('Received'));
  if (spent.error) errors.push(AMOUNT_MESSAGES[spent.error]('Spent'));

  let sidesValid = true;
  if (!received.error && !spent.error) {
    if (received.value > 0 && spent.value > 0) {
      errors.push('Hanya salah satu dari Received atau Spent yang boleh lebih dari 0');
      sidesValid = false;
    } else if (received.value === 0 && spent.value === 0) {
      errors.push('Salah satu dari Received atau Spent harus lebih dari 0');
      sidesValid = false;
    }
  }

  const description = isBlank(source.Description) ? '' : String(source.Description).trim();
  let isDescriptionValid = true;
  if (!description) {
    errors.push('Description wajib diisi');
    isDescriptionValid = false;
  } else if (description.length > DESCRIPTION_MAX_LENGTH) {
    errors.push(`Description maksimal ${DESCRIPTION_MAX_LENGTH} karakter`);
    isDescriptionValid = false;
  }

  if (unexpectedFields.length > 0) {
    errors.push(`Kolom tidak dikenal: ${unexpectedFields.join(', ')}`);
  }

  const isReceivedValid = !received.error && sidesValid;
  const isSpentValid = !spent.error && sidesValid;
  const isValid = errors.length === 0;

  return {
    date,
    received: received.value,
    spent: spent.value,
    amount: isReceivedValid && isSpentValid ? received.value - spent.value : null,
    description,
    isDateValid,
    isReceivedValid,
    isSpentValid,
    isDescriptionValid,
    isValid,
    errors,
  };
};

module.exports = {
  IMPORT_ALLOWED_FIELDS,
  IMPORT_DATE_FORMATS,
  DESCRIPTION_MAX_LENGTH,
  parseImportDate,
  parseImportAmount,
  validateImportRow,
};
