const XLSX = require('xlsx');
const ApiError = require('../../utils/ApiError');
// Use the same Excel/UTF-8 CSV decoder as the COA import.
const { readAccountWorkbook: readWorkbook } = require('../account/account.importFile');
const { HEADER_ROW, MAX_IMPORT_ROWS, columnsOf } = require('./productImport.columns');

const normalizeHeader = (value) =>
  String(value ?? '')
    .replace(/\*/g, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim()
    .toLowerCase();

/** Decode styled templates and plain Excel/CSV files, preserving source row numbers and rejecting formulas. */
const readRows = (bytes, filename, definition) => {
  try {
    const workbook = readWorkbook(filename, bytes);
    const fallback = workbook.SheetNames.find((name) => !/^(Petunjuk|Referensi|Reference|Account References)/i.test(name));
    const sheet =
      workbook.Sheets[definition.sheet] ||
      (definition.legacySheets || []).map((name) => workbook.Sheets[name]).find(Boolean) ||
      workbook.Sheets[fallback];
    if (!sheet?.['!ref']) throw new ApiError(400, 'File belum berisi data.');
    const range = XLSX.utils.decode_range(sheet['!ref']);
    if (range.e.r > MAX_IMPORT_ROWS + HEADER_ROW || range.e.c > 100)
      throw new ApiError(400, `Maksimal ${MAX_IMPORT_ROWS} baris data dan 101 kolom per import.`);
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', blankrows: true, range: 0 });
    const aliases = new Map();
    columnsOf(definition).forEach((column) =>
      [column.title, column.key, ...(column.aliases || [])].forEach((name) => aliases.set(normalizeHeader(name), column.key))
    );
    const headerIndex = rows
      .slice(0, 10)
      .findIndex((row) =>
        row.some((value) => aliases.get(normalizeHeader(value)) === definition.columns.find((column) => column.required).key)
      );
    if (headerIndex < 0) throw new ApiError(400, 'Header tidak sesuai. Gunakan template import terbaru.');
    const columns = new Map();
    rows[headerIndex].forEach((value, col) => {
      const key = aliases.get(normalizeHeader(value));
      if (!key) return;
      if (columns.has(key)) throw new ApiError(400, `Kolom ganda: ${value}`);
      columns.set(key, col);
    });
    const missing = definition.columns.filter(
      (column) => (column.required || column.requiredHeader) && !columns.has(column.key)
    );
    if (missing.length)
      throw new ApiError(400, `Kolom wajib tidak ditemukan: ${missing.map((column) => column.title).join(', ')}`);
    const data = rows
      .slice(headerIndex + 1)
      .map((row, index) => {
        const rowNumber = headerIndex + index + 2;
        const errors = [];
        const values = {};
        columns.forEach((col, key) => {
          values[key] = row[col] ?? '';
          if (sheet[XLSX.utils.encode_cell({ r: rowNumber - 1, c: col })]?.f)
            errors.push({ field: key, message: 'Gunakan nilai, bukan rumus Excel.' });
        });
        if (definition.strictWidth && row.slice(rows[headerIndex].length).some((value) => String(value).trim())) {
          errors.push({ field: 'file', message: 'Kolom berlebih. Jangan gunakan pemisah ribuan.' });
        }
        if (definition.rejectAllFormulas) {
          for (let col = 0; col <= range.e.c; col += 1) {
            if (
              ![...columns.values()].includes(col) &&
              (sheet[XLSX.utils.encode_cell({ r: rowNumber - 1, c: col })]?.f || /^=/.test(String(row[col] ?? '').trim()))
            )
              errors.push({ field: 'file', message: 'Gunakan nilai, bukan rumus Excel, termasuk pada kolom tambahan.' });
          }
        }
        return { rowNumber, values, errors };
      })
      .filter((row) => row.errors.length || Object.values(row.values).some((value) => String(value).trim()));
    if (!data.length) throw new ApiError(400, 'File belum berisi data.');
    if (data.length > MAX_IMPORT_ROWS) throw new ApiError(400, `Maksimal ${MAX_IMPORT_ROWS} baris data per import.`);
    return data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, 'File tidak dapat dibaca. Gunakan template Excel atau CSV UTF-8.');
  }
};

module.exports = { readRows };
