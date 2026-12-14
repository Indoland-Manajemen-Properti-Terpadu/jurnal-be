const XLSX = require('xlsx');
// ESLint's legacy resolver does not understand this package's exports map.
// eslint-disable-next-line import/no-unresolved
const { parse } = require('csv/sync');
const ApiError = require('../../utils/ApiError');

/** Decode CSV into string cells so codes and whitespace retain their original meaning. */
const readAccountWorkbook = (filename, bytes) => {
  if (!/\.(xlsx|xls|csv)$/i.test(filename || '')) {
    throw new ApiError(400, 'Gunakan file Excel (.xlsx/.xls) atau CSV (.csv).');
  }
  if (!/\.csv$/i.test(filename)) return XLSX.read(bytes, { type: 'buffer' });

  try {
    const source = bytes.toString('utf8');
    if (!Buffer.from(source, 'utf8').equals(bytes)) throw new Error('Invalid UTF-8');
    const firstLine = source.split(/\r?\n/).find((line) => line.trim()) || '';
    const rows = parse(source, {
      bom: true,
      delimiter: firstLine.includes(';') ? ';' : ',',
      skip_empty_lines: false,
      relax_column_count: true,
    });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Account Template');
    return workbook;
  } catch (error) {
    throw new ApiError(400, 'File CSV tidak dapat dibaca. Gunakan CSV UTF-8 dengan pemisah koma atau titik koma.');
  }
};

module.exports = { readAccountWorkbook };
