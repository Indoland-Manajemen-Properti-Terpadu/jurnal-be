/**
 * Account number and import column rules. Pure (no mongoose) so they can be unit tested.
 */

// First digit of the account number per category: 1 aset, 2 kewajiban, 3 ekuitas, 4 pendapatan, 5 HPP, 6 beban,
// 7 pendapatan lainnya, 8 beban lainnya. Reports group accounts by this digit, so it must match the category.
const CATEGORY_NUMBER_PREFIX = {
  KB: '1',
  AR: '1',
  PSD: '1',
  ALL: '1',
  AT: '1',
  DA: '1',
  ALN: '1',
  AP: '2',
  KLL: '2',
  KJP: '2',
  EKU: '3',
  PDP: '4',
  HPP: '5',
  BOP: '6',
  PLN: '7',
  BLN: '8',
};

/**
 * @param {string} categoryID category code such as KB, BOP
 * @returns {string|null} the digit an account number of this category starts with, null for an unknown category
 */
const expectedNumberPrefix = (categoryID) => CATEGORY_NUMBER_PREFIX[categoryID] || null;

/** Build a category dropdown label with its account-number prefix. */
const categoryImportLabel = (category) => {
  const prefix = expectedNumberPrefix(category.categoryID);
  return prefix ? `${prefix}-XXXX ${category.name}` : category.name;
};

/**
 * @param {string} accountNumber
 * @param {{categoryID: string, name?: string}} category
 * @returns {string|null} a message when the number does not start with the digit of the category, otherwise null
 */
const accountNumberCategoryError = (accountNumber, category) => {
  const prefix = category ? expectedNumberPrefix(category.categoryID) : null;
  if (!prefix) return null;
  const number = String(accountNumber || '').trim();
  if (!number || number.startsWith(prefix)) return null;
  return `Nomor akun ${number} tidak sesuai kategori ${
    category.name || category.categoryID
  }: nomor akun kategori ini harus diawali angka ${prefix} (contoh ${prefix}-xxxxx)`;
};

// Import columns, found by header name (not by position). The first name of each list is the template header.
const IMPORT_COLUMNS = [
  {
    // Keep the legacy key for the import preview API; the current template accepts category names.
    key: 'categoryID',
    required: true,
    names: ['Category', 'Kategori', 'Category ID', 'Kategori ID', 'ID Kategori', 'Kode Kategori'],
  },
  { key: 'accountNumber', required: true, names: ['Account Number', 'Nomor Akun', 'Kode Akun', 'No Akun'] },
  { key: 'name', required: true, names: ['Account Name', 'Nama Akun'] },
  { key: 'isContraText', names: ['Is Contra', 'Kontra', 'Akun Kontra'] },
  { key: 'defaultTaxText', names: ['Default Tax', 'Pajak Default'] },
  { key: 'desc', names: ['Description', 'Deskripsi', 'Keterangan'] },
  { key: 'headAccountNumber', names: ['Head Account Number', 'Nomor Akun Induk', 'Kode Akun Induk'] },
];

// "Is Contra (Ya/Tidak)" -> "is contra"
const normalizeHeader = (value) =>
  String(value === undefined || value === null ? '' : value)
    .replace(/\(.*?\)/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const HEADER_TO_KEY = new Map();
IMPORT_COLUMNS.forEach((column) => column.names.forEach((name) => HEADER_TO_KEY.set(normalizeHeader(name), column.key)));

/**
 * Map the header row of an import file to column indexes. Unknown columns (such as the information columns of an
 * export) are ignored.
 * @param {Array} headerRow first row of the sheet
 * @returns {{columns: Object<string, number>, categoryByName: boolean, error: string|null}}
 */
const resolveImportColumns = (headerRow) => {
  const columns = {};
  const duplicated = [];
  (headerRow || []).forEach((cell, index) => {
    const key = HEADER_TO_KEY.get(normalizeHeader(cell));
    if (!key) return;
    if (columns[key] !== undefined) duplicated.push(String(cell).trim());
    else columns[key] = index;
  });

  const missing = IMPORT_COLUMNS.filter((column) => column.required && columns[column.key] === undefined).map(
    (column) => column.names[0]
  );
  let error = null;
  if (missing.length > 0) {
    error = `Header file tidak sesuai template. Kolom wajib tidak ditemukan: ${missing.join(
      ', '
    )}. Gunakan template import terbaru`;
  } else if (duplicated.length > 0) {
    error = `Header file tidak sesuai template. Kolom ganda: ${duplicated.join(', ')}`;
  }
  const categoryByName = ['category', 'kategori'].includes(normalizeHeader((headerRow || [])[columns.categoryID]));
  return { columns, categoryByName, error };
};

/**
 * @param {Array} row a sheet row
 * @param {Object<string, number>} columns result of `resolveImportColumns`
 * @param {string} key
 * @returns {*} the cell of the column, '' when the file has no such column
 */
const cellOf = (row, columns, key) => (columns[key] === undefined ? '' : row[columns[key]]);

/** COA codes use X-XXXXX; legacy compact numeric codes remain supported. Do not silently trim codes. */
const accountImportNumberError = (number) => {
  const text = String(number || '');
  return !/^\d-\d{5}$/.test(text) && !/^\d{4,50}$/.test(text)
    ? 'Format nomor akun tidak valid. Gunakan X-XXXXX (contoh 1-10001) atau kode angka lama 4-50 digit, tanpa spasi.'
    : null;
};

module.exports = {
  CATEGORY_NUMBER_PREFIX,
  IMPORT_COLUMNS,
  expectedNumberPrefix,
  categoryImportLabel,
  accountNumberCategoryError,
  normalizeHeader,
  resolveImportColumns,
  cellOf,
  accountImportNumberError,
};
