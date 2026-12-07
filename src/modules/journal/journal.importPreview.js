const { roundMoney } = require('../../utils/money');

/** Mark the complete transaction invalid if any one of its lines has an error, and format the preview only. */
const buildPreview = (groups, details, precision) => {
  const errors = [...details];
  groups.forEach((lines) => {
    const rowNumbers = new Set(lines.map((line) => line.row));
    if (errors.some((error) => rowNumbers.has(error.row))) {
      lines.forEach((line) => {
        if (!errors.some((error) => error.row === line.row)) {
          errors.push({
            row: line.row,
            field: 'journal',
            message: 'Jurnal ini memiliki baris tidak valid. Perbaiki semua baris sebelum menyimpan.',
          });
        }
      });
    }
  });
  const rows = groups
    .flat()
    .map((line) => ({
      row: line.row,
      journalCode: line.journalCode,
      // No number is reserved by a read-only preview. Retained as null for older consumers.
      transactionNumber: null,
      transactionDate: line.transactionDate,
      accountNumber: line.accountNumber,
      description: line.description,
      notes: line.notes,
      debit: Number.isFinite(line.debit) ? roundMoney(line.debit, precision) : null,
      credit: Number.isFinite(line.credit) ? roundMoney(line.credit, precision) : null,
      errors: errors.filter((error) => error.row === line.row),
    }))
    .sort((a, b) => a.row - b.row);
  const invalidRows = rows.filter((row) => row.errors.length > 0).length;
  const validTransactions = groups.filter((lines) =>
    lines.every((line) => !errors.some((error) => error.row === line.row))
  ).length;
  return {
    precision,
    rows,
    totalRows: rows.length,
    validRows: rows.length - invalidRows,
    invalidRows,
    totalTransactions: groups.length,
    validTransactions,
    invalidTransactions: groups.length - validTransactions,
    canImport: rows.length > 0 && invalidRows === 0,
  };
};

module.exports = { buildPreview };
