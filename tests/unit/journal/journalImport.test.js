/* eslint-disable no-param-reassign, prefer-destructuring */
const XLSX = require('xlsx');
const ExcelJS = require('exceljs');
const {
  COLUMNS,
  readImportRows,
  validateImportRows,
  parseAmount,
  isBalanced,
} = require('../../../src/modules/journal/journal.import');
const { createTemplateWorkbook } = require('../../../src/modules/journal/journal.importTemplate');
const { excelMoneyFormat } = require('../../../src/utils/money');

const header = COLUMNS.map((column) => column.key);
const data = [
  ['J1', '01/12/2026', '001-100', 'Kas', 1000.125, 0, 'Setoran'],
  ['J1', '01/12/2026', '003-100', 'Modal', 0, 1000.125, ''],
];
const workbookBuffer = (rows, bookType = 'xlsx') => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Journal Template');
  return XLSX.write(workbook, { type: 'buffer', bookType });
};
const groupsOf = (rows) => validateImportRows(readImportRows(workbookBuffer(rows), 'jurnal.xlsx'));
const issuesOf = (rows) => {
  try {
    groupsOf(rows);
  } catch (error) {
    return error.data.details;
  }
  throw new Error('Expected invalid import');
};

describe('journal import decoding and monetary validation', () => {
  test.each(['xlsx', 'xls'])('reads %s and preserves fractional amounts and text account codes', (format) => {
    const rows = readImportRows(workbookBuffer([header, ...data], format), `journal.${format}`);
    const [lines] = validateImportRows(rows);
    expect(lines[0]).toMatchObject({
      row: 2,
      journalCode: 'J1',
      transactionDate: '2026-12-01',
      accountNumber: '001-100',
      debit: 1000.125,
    });
    expect(lines[1].credit).toBe(1000.125);
  });

  test.each([',', ';'])('keeps legacy CSV headers, decimals, BOM and blank row numbers (%s)', (delimiter) => {
    const csv = `\uFEFF${[header.join(delimiter), '', ...data.map((row) => row.join(delimiter))].join('\r\n')}`;
    const rows = readImportRows(Buffer.from(csv), 'journal.csv');
    expect(rows[0].row).toBe(3);
    expect(validateImportRows(rows)[0][0].debit).toBe(1000.125);
  });

  test('reads decimal commas from a semicolon CSV', () => {
    const csv = [
      header.join(';'),
      ...data.map((row) => row.map((value) => String(value).replace('1000.125', '1000,125')).join(';')),
    ].join('\n');
    expect(validateImportRows(readImportRows(Buffer.from(csv), 'file.csv'))[0][1].credit).toBe(1000.125);
  });

  test.each(['Rp 1000', '1.000,25', '1,000.25', '1.2x', 'Infinity', true, '1e3', '0x10'])(
    'rejects malformed amount %s',
    (amount) => {
      expect(Number.isNaN(parseAmount(amount))).toBe(true);
    }
  );

  test('balances decimal values exactly without rounding to cents or to site precision', () => {
    expect(
      isBalanced([
        { debit: 0.1, credit: 0 },
        { debit: 0.2, credit: 0 },
        { debit: 0, credit: 0.3 },
      ])
    ).toBe(true);
    expect(isBalanced([{ debit: 1.0001, credit: 1.0002 }])).toBe(false);
    expect(isBalanced([{ debit: 1e-7, credit: 1e-7 }])).toBe(true);
    const split = [
      data[0].map((value, i) => (i === 4 ? 0.1 : value)),
      data[0].map((value, i) => (i === 4 ? 0.2 : value)),
      data[1].map((value, i) => (i === 5 ? 0.3 : value)),
    ];
    expect(groupsOf([header, ...split])).toHaveLength(1);
  });

  test.each([
    [
      'invalid calendar date',
      (rows) => {
        rows[0][1] = '31/02/2026';
      },
      'transactionDate',
    ],
    [
      'future date',
      (rows) => {
        rows[0][1] = '01/01/2099';
        rows[1][1] = '01/01/2099';
      },
      'transactionDate',
    ],
    [
      'missing group code',
      (rows) => {
        rows[0][0] = '';
      },
      'journalCode',
    ],
    [
      'oversized group code',
      (rows) => {
        rows[0][0] = 'J'.repeat(51);
      },
      'journalCode',
    ],
    [
      'missing account',
      (rows) => {
        rows[0][2] = '';
      },
      'accountNumber',
    ],
    [
      'same account',
      (rows) => {
        rows[1][2] = rows[0][2];
      },
      'journal',
    ],
    [
      'different dates for one number',
      (rows) => {
        rows[1][1] = '02/12/2026';
      },
      'journal',
    ],
    [
      'unbalanced fractions',
      (rows) => {
        rows[1][5] = 1000.1251;
      },
      'journal',
    ],
    [
      'negative amount',
      (rows) => {
        rows[0][4] = -1;
      },
      'debit/credit',
    ],
    [
      'two-sided line',
      (rows) => {
        rows[0][5] = 1;
      },
      'debit/credit',
    ],
    [
      'zero line',
      (rows) => {
        rows[0][4] = 0;
      },
      'debit/credit',
    ],
    [
      'nonfinite amount',
      (rows) => {
        rows[0][4] = 'NaN';
      },
      'debit/credit',
    ],
  ])('rejects %s with row and field details', (_, change, field) => {
    const rows = data.map((row) => [...row]);
    change(rows);
    expect(issuesOf([header, ...rows])).toEqual(expect.arrayContaining([expect.objectContaining({ row: 2, field })]));
  });

  test('supports native Excel dates and numeric date serials', () => {
    const rows = data.map((row) => [...row]);
    rows[0][1] = new Date('2026-12-01T00:00:00Z');
    rows[1][1] = 46357;
    expect(groupsOf([header, ...rows])[0].map((row) => row.transactionDate)).toEqual(['2026-12-01', '2026-12-01']);
  });

  test('honors the Excel 1904 date epoch, including cells formatted as dates', () => {
    const workbook = XLSX.utils.book_new();
    workbook.Workbook = { WBProps: { date1904: true } };
    const rows = data.map((row) => row.map((value, i) => (i === 1 ? 44895 : value)));
    const sheet = XLSX.utils.aoa_to_sheet([header, ...rows]);
    sheet.B2.z = 'dd/mm/yyyy';
    sheet.B3.z = 'dd/mm/yyyy';
    XLSX.utils.book_append_sheet(workbook, sheet, 'Journal Template');
    const bytes = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    expect(readImportRows(bytes, 'mac-excel.xlsx').map((row) => row.transactionDate)).toEqual(['2026-12-01', '2026-12-01']);
  });

  test('rejects rows that invoke the reserved opening-balance posting behavior', () => {
    const rows = data.map((row) => [...row]);
    rows[0][3] = 'Opening Balance';
    expect(issuesOf([header, ...rows])).toEqual(
      expect.arrayContaining([expect.objectContaining({ row: 2, field: 'description' })])
    );
  });

  test('enforces the row limit on CSV imports', () => {
    const records = [header.join(','), ...Array.from({ length: 5001 }, () => data[0].join(','))];
    expect(() => readImportRows(Buffer.from(records.join('\n')), 'large.csv')).toThrow('Maksimal 5000 baris');
  });

  test('rejects formulas, missing or repeated headers, corrupt files and empty templates', async () => {
    const formula = data.map((row) => [...row]);
    formula[0][4] = { f: '1000+0.125', v: 1000.125, t: 'n' };
    expect(() => groupsOf([header, ...formula])).toThrow('Import dibatalkan');
    expect(() => groupsOf([header.slice(1), ...data])).toThrow('Kolom tidak lengkap');
    expect(() => groupsOf([[...header, 'Debit'], ...data])).toThrow('tidak boleh berulang');
    expect(() => readImportRows(Buffer.from('bad data'), 'file.xlsx')).toThrow('File tidak dapat dibaca');
    expect(() => readImportRows(Buffer.from('bad data'), 'file.pdf')).toThrow('Gunakan file Excel');
    const empty = await createTemplateWorkbook().xlsx.writeBuffer();
    expect(() => readImportRows(empty, 'journal.xlsx')).toThrow('File belum berisi');
  });

  test('reads by header name even when columns are reordered', () => {
    const order = [2, 5, 1, 6, 4, 0, 3];
    expect(groupsOf([order.map((i) => header[i]), ...data.map((row) => order.map((i) => row[i]))])[0][0].debit).toBe(
      1000.125
    );
  });

  test.each(['Transaction Number', 'transactionNumber', 'Nomor Transaksi'])(
    'treats legacy header %s as a file-local grouping alias, preserving text codes',
    (legacyHeader) => {
      const legacy = [legacyHeader, ...header.slice(1)];
      const [group] = groupsOf([legacy, ...data]);
      expect(group[0]).toMatchObject({ journalCode: 'J1' });
      expect(group[0]).not.toHaveProperty('transactionNumber');
      expect(() => groupsOf([[...header, legacyHeader], ...data])).toThrow('tidak boleh berulang');
    }
  );

  test('keeps codes as trimmed case-sensitive text and groups nonadjacent rows', () => {
    const records = [
      ...data.map((row) => row.map((value, i) => (i === 0 ? ' 001 ' : value))),
      ...data.map((row) => row.map((value, i) => (i === 0 ? 'j1' : value))),
      ...data,
    ];
    const order = [0, 2, 4, 1, 3, 5];
    const groups = groupsOf([header, ...order.map((i) => records[i])]);
    expect(groups.map((group) => group[0].journalCode)).toEqual(['001', 'j1', 'J1']);
    expect(groups.map((group) => group.length)).toEqual([2, 2, 2]);
  });
});

describe('styled journal template', () => {
  test('matches contact styling and round-trips user entries with a precision other than 2', async () => {
    const workbook = createTemplateWorkbook(
      [
        { accountNumber: '001-100', name: 'Kas' },
        { accountNumber: '003-100', name: 'Modal' },
      ],
      3
    );
    const sheet = workbook.getWorksheet('Journal Template');
    data.forEach((values, i) => {
      values.forEach((value, col) => {
        sheet.getCell(i + 6, col + 1).value = value;
      });
    });
    const bytes = await workbook.xlsx.writeBuffer();
    const saved = new ExcelJS.Workbook();
    await saved.xlsx.load(bytes);
    const input = saved.getWorksheet('Journal Template');
    expect(input.getCell('A1').font).toMatchObject({ name: 'Calibri', size: 14, bold: true, color: { argb: 'FF1E3A8A' } });
    expect(input.getCell('A4').fill.fgColor.argb).toBe('FF002B7F');
    expect(input.getCell('C4').fill.fgColor.argb).toBe('FF0284C7');
    expect(input.getCell('A5').value).toBe('Journal Code *');
    expect(input.getCell('A6').fill.fgColor.argb).toBe('FFFFFFFF');
    expect(input.getCell('A7').fill.fgColor.argb).toBe('FFF8FAFC');
    expect(input.getCell('E6').numFmt).toBe(excelMoneyFormat(3));
    expect(input.getCell('C6').numFmt).toBe('@');
    expect(input.views[0]).toMatchObject({ state: 'frozen', ySplit: 5 });
    expect(input.getCell('C6').dataValidation.formulae[0]).toContain("'Account Reference'!");
    expect(saved.getWorksheet('Reference & Options Guide')).toBeDefined();
    const [lines] = validateImportRows(readImportRows(bytes, 'journals-template.xlsx'));
    expect(lines[0]).toMatchObject({ row: 6, accountNumber: '001-100', debit: 1000.125 });
  });
});
