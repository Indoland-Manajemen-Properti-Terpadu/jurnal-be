/* global BigInt */
/** Excel/CSV decoding and validation, without database access. */
const path = require('path');
const XLSX = require('xlsx');
// ESLint's legacy resolver does not understand this package's exports map.
// eslint-disable-next-line import/no-unresolved
const { parse } = require('csv/sync');
const moment = require('moment');
const ApiError = require('../../utils/ApiError');
const { readExcelWorkbook } = require('../account/account.importFile');
const { getLineError, hasDistinctAccounts, isTransactionDateAllowed, MESSAGES } = require('./journal.rules');

const MAX_IMPORT_ROWS = 5000;
const COLUMNS = [
  {
    key: 'journalCode',
    title: 'Journal Code',
    aliases: ['Kode Jurnal', 'Kode Kelompok', 'transactionNumber', 'Transaction Number', 'Nomor Transaksi'],
    required: true,
    width: 24,
  },
  { key: 'transactionDate', title: 'Transaction Date', aliases: ['Tanggal Transaksi'], required: true, width: 23 },
  { key: 'accountNumber', title: 'Account Number', aliases: ['Nomor Akun'], required: true, width: 24 },
  { key: 'description', title: 'Description', aliases: ['Deskripsi'], width: 40 },
  { key: 'debit', title: 'Debit', aliases: [], width: 23 },
  { key: 'credit', title: 'Credit', aliases: ['Kredit'], width: 23 },
  { key: 'notes', title: 'Notes', aliases: ['Catatan'], width: 40 },
];
const normalizeHeader = (value) =>
  String(value || '')
    .replace(/[\s_*]/g, '')
    .toLowerCase();
const isBlank = (value) => value === null || value === undefined || String(value).trim() === '';

const importError = (details) =>
  new ApiError(400, 'Import dibatalkan. Perbaiki kesalahan pada file lalu unggah kembali.', {
    errorCode: 'JOURNAL_IMPORT_INVALID',
    details,
  });

/** Accept native numeric cells or plain decimal text, never silently truncate or strip currency text. */
const parseAmount = (value) => {
  if (isBlank(value)) return 0;
  const parts = String(value).trim().replace(/^-/, '').split(/[.,]/);
  if (typeof value !== 'number' && (parts.length > 2 || !parts.every((part) => /^\d+$/.test(part)))) return NaN;
  const number = typeof value === 'number' ? value : Number(String(value).trim().replace(',', '.'));
  return Number.isFinite(number) ? number : NaN;
};

/** Sum canonical decimal values as integers at a common scale; 0.1 + 0.2 balances 0.3. */
const isBalanced = (lines) => {
  const parts = lines.flatMap((line) =>
    [line.debit, -line.credit].map((value) => {
      const [base, exponent = '0'] = String(value).split('e');
      const [integer, fraction = ''] = base.split('.');
      return { digits: BigInt(integer + fraction), scale: fraction.length - Number(exponent) };
    })
  );
  const scale = Math.max(0, ...parts.map((part) => part.scale));
  return parts.reduce((sum, part) => sum + part.digits * BigInt(10) ** BigInt(scale - part.scale), BigInt(0)) === BigInt(0);
};

const parseDate = (value, date1904 = false) => {
  let date;
  if (value instanceof Date) date = moment.utc(value);
  else if (typeof value === 'number') {
    const serial = value > 0 && XLSX.SSF.parse_date_code(value, { date1904 });
    date = serial && moment.utc([serial.y, serial.m - 1, serial.d]);
  } else date = moment.utc(String(value || '').trim(), ['DD/MM/YYYY', 'YYYY-MM-DD'], true);
  return date && date.isValid() ? date.format('YYYY-MM-DD') : null;
};

/** Read styled templates (header row 5) and legacy flat files (header row 1). */
const readImportRows = (buffer, filename) => {
  const extension = path.extname(filename || '').toLowerCase();
  if (!['.xlsx', '.xls', '.csv'].includes(extension)) {
    throw new ApiError(400, 'Gunakan file Excel (.xlsx/.xls) atau CSV (.csv).');
  }
  let matrix;
  let sheet;
  let date1904 = false;
  try {
    if (extension === '.csv') {
      const source = buffer.toString('utf8');
      // A semicolon-separated CSV is common when saved from Indonesian Excel.
      const firstLine = source.split(/\r?\n/)[0];
      const delimiter = firstLine.includes(';') ? ';' : ',';
      matrix = parse(source, { bom: true, delimiter, skip_empty_lines: false, relax_column_count: true });
    } else {
      if (extension === '.xlsx' && buffer.slice(0, 2).toString() !== 'PK') throw new Error('Invalid workbook');
      // Keep serials: SheetJS cellDates conversion ignores the 1904 epoch in some workbooks.
      const workbook = readExcelWorkbook(buffer, { cellDates: false });
      sheet = workbook.Sheets['Journal Template'] || workbook.Sheets[workbook.SheetNames[0]];
      if (!sheet || !sheet['!ref']) throw new Error('Empty workbook');
      const range = XLSX.utils.decode_range(sheet['!ref']);
      if (range.e.r > MAX_IMPORT_ROWS + 10 || range.e.c > 100) throw new Error('Workbook terlalu besar');
      matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true, range: 0, blankrows: true });
      date1904 = Boolean(workbook.Workbook && workbook.Workbook.WBProps && workbook.Workbook.WBProps.date1904);
    }
  } catch (error) {
    throw new ApiError(
      400,
      `File tidak dapat dibaca. Pastikan format Excel/CSV valid (maksimal ${MAX_IMPORT_ROWS} baris data).`
    );
  }

  const headerIndex = matrix.slice(0, 10).findIndex((row) => {
    const headers = row.map(normalizeHeader);
    return COLUMNS.every((column) =>
      [column.key, column.title, ...column.aliases].some((alias) => headers.includes(normalizeHeader(alias)))
    );
  });
  if (headerIndex < 0) throw new ApiError(400, 'Kolom tidak lengkap. Gunakan template import jurnal yang disediakan.');
  const headers = matrix[headerIndex].map(normalizeHeader);
  const indexes = COLUMNS.map((column) => {
    const aliases = [column.key, column.title, ...column.aliases].map(normalizeHeader);
    const matches = headers.map((header, i) => (aliases.includes(header) ? i : -1)).filter((i) => i >= 0);
    if (matches.length !== 1) throw new ApiError(400, `Kolom ${column.title} tidak boleh berulang.`);
    return matches[0];
  });
  const rows = [];
  matrix.slice(headerIndex + 1).forEach((values, index) => {
    // A formula without a cached result reads as blank; keep the row so the formula is rejected.
    const hasFormula =
      sheet && indexes.some((col) => sheet[XLSX.utils.encode_cell({ r: headerIndex + index + 1, c: col })]?.f);
    if (values.every(isBlank) && !hasFormula) return;
    const row = { row: headerIndex + index + 2 };
    COLUMNS.forEach((column, i) => {
      if (sheet) {
        const cell = sheet[XLSX.utils.encode_cell({ r: row.row - 1, c: indexes[i] })];
        if (cell && cell.f) {
          row.errors = [
            ...(row.errors || []),
            { row: row.row, field: column.key, message: 'Gunakan nilai, bukan rumus Excel.' },
          ];
        }
      }
      row[column.key] = values[indexes[i]];
    });
    row.transactionDate = parseDate(row.transactionDate, date1904);
    rows.push(row);
  });
  if (rows.length === 0) throw new ApiError(400, 'File belum berisi data jurnal.');
  if (rows.length > MAX_IMPORT_ROWS) throw new ApiError(400, `Maksimal ${MAX_IMPORT_ROWS} baris data per import.`);
  return rows;
};

/** Validate every line and group by file-local code, never by the system journal number. */
const inspectImportRows = (rows) => {
  const details = rows.flatMap((row) => row.errors || []);
  const groups = new Map();
  rows.forEach((raw) => {
    const line = { ...raw };
    const addError = (field, message) => details.push({ row: line.row, field, message });
    const rawCode = line.journalCode;
    line.journalCode = isBlank(rawCode) ? '' : String(rawCode).trim();
    if (
      !['string', 'number'].includes(typeof rawCode) ||
      (typeof rawCode === 'number' && !Number.isFinite(rawCode)) ||
      !line.journalCode ||
      line.journalCode.length > 50
    ) {
      addError('journalCode', 'Kode kelompok jurnal wajib diisi, maksimal 50 karakter (contoh J1).');
    }
    if (!line.transactionDate) addError('transactionDate', 'Tanggal wajib valid: DD/MM/YYYY atau YYYY-MM-DD.');
    else if (!isTransactionDateAllowed(line.transactionDate)) addError('transactionDate', MESSAGES.futureDate);
    line.accountNumber = String(line.accountNumber || '').trim();
    if (!line.accountNumber) addError('accountNumber', 'Nomor akun wajib diisi.');
    line.description = String(line.description || '').trim();
    // The shared posting service reserves this exact description for updating opening-balance details.
    if (line.description === 'Opening Balance') addError('description', 'Gunakan menu Saldo Awal untuk mengisi saldo awal.');
    line.notes = String(line.notes || '').trim();
    line.debit = parseAmount(line.debit);
    line.credit = parseAmount(line.credit);
    if (!Number.isFinite(line.debit) || !Number.isFinite(line.credit)) {
      addError('debit/credit', 'Nominal harus angka tanpa pemisah ribuan atau simbol mata uang.');
    } else {
      const error = getLineError(line);
      if (error) addError('debit/credit', error);
    }
    const key = line.journalCode;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(line);
  });
  groups.forEach((lines) => {
    let message;
    if (lines.length < 2) message = 'Setiap jurnal harus memiliki minimal 2 baris.';
    else if (new Set(lines.map((line) => line.transactionDate)).size > 1)
      message = 'Tanggal harus sama untuk kode kelompok jurnal yang sama.';
    else if (new Set(lines.map((line) => line.notes).filter(Boolean)).size > 1)
      message = 'Catatan harus sama untuk satu jurnal (boleh diisi hanya di baris pertama).';
    else if (!hasDistinctAccounts(lines.map((line) => ({ account: line.accountNumber })))) message = MESSAGES.sameAccount;
    else if (lines.every((line) => Number.isFinite(line.debit) && Number.isFinite(line.credit)) && !isBalanced(lines)) {
      message = 'Total debit dan kredit jurnal harus seimbang.';
    }
    if (message) lines.forEach((line) => details.push({ row: line.row, field: 'journal', message }));
  });
  return { groups: [...groups.values()], details };
};

const validateImportRows = (rows) => {
  const result = inspectImportRows(rows);
  if (result.details.length) throw importError(result.details);
  return result.groups;
};

module.exports = {
  COLUMNS,
  MAX_IMPORT_ROWS,
  readImportRows,
  inspectImportRows,
  validateImportRows,
  parseAmount,
  isBalanced,
  importError,
};
