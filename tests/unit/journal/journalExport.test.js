const Joi = require('joi');
const {
  HEADER,
  buildJournalRows,
  buildCsvRows,
  buildXlsxRows,
  buildPdfHtml,
  exportFilename,
  safeCell,
} = require('../../../src/modules/journal/journal.export');
const { exportJournals } = require('../../../src/modules/journal/journal.validations');

const journals = [
  {
    transactionNumber: 'JV-001',
    transactionDate: '2026-11-01T00:00:00.000Z',
    status: 'ACTIVE',
    transactionType: 'DEFAULT',
    sourceType: null,
    notes: 'Penerimaan <kas>',
    transactionDetail: [
      { account: { accountNumber: '1-10001', name: 'Kas' }, description: 'Terima', debit: 1000, credit: 0 },
      { account: { accountNumber: '4-10001', name: 'Pendapatan' }, description: '=HYPERLINK("x")', debit: 0, credit: 1000 },
    ],
    totalDebit: 1000,
    totalCredit: 1000,
  },
];

describe('buildJournalRows', () => {
  const rows = buildJournalRows(journals);

  test('one row per detail line plus a total row per journal', () => {
    expect(rows).toHaveLength(3);
    rows.forEach((row) => expect(row).toHaveLength(HEADER.length));
  });

  test('detail rows carry account, debit and credit', () => {
    expect(rows[0].slice(6, 11)).toEqual(['1-10001', 'Kas', 'Terima', 1000, 0]);
    expect(rows[1].slice(9, 11)).toEqual([0, 1000]);
  });

  test('total row repeats the journal totals', () => {
    expect(rows[2].slice(8, 11)).toEqual(['Total', 1000, 1000]);
  });

  test('manual journals show Manual as source', () => {
    expect(rows[0][4]).toBe('Manual');
  });

  test('formula-like text is neutralised for Excel', () => {
    expect(rows[1][8]).toBe('\'=HYPERLINK("x")');
    expect(safeCell('Kas')).toBe('Kas');
    expect(safeCell(5)).toBe(5);
  });
});

describe('asset journals', () => {
  const assetJournal = {
    ...journals[0],
    sourceType: 'ASSET_PURCHASE',
    asset: { code: 'AST-1', name: 'Genset <A>', vendor: { name: '=PT Maju' }, location: 'Tower A - Lt 2' },
  };

  test('detail rows carry vendor and location, the total row leaves them empty', () => {
    const rows = buildJournalRows([assetJournal]);
    expect(rows[0].slice(11)).toEqual(["'=PT Maju", 'Tower A - Lt 2']);
    expect(rows[1].slice(11)).toEqual(["'=PT Maju", 'Tower A - Lt 2']);
    expect(rows[2].slice(11)).toEqual(['', '']);
  });

  test('journals without an asset leave vendor and location empty', () => {
    expect(buildJournalRows(journals)[0].slice(11)).toEqual(['', '']);
  });

  test('pdf shows the asset line, escaped', () => {
    const html = buildPdfHtml([assetJournal], '2026-11-01', '2026-11-30');
    expect(html).toContain('Aset: AST-1 - Genset &lt;A&gt;');
    expect(html).toContain('Lokasi Tower A - Lt 2');
  });
});

describe('formats', () => {
  test('csv is header + data', () => {
    const csv = buildCsvRows(journals);
    expect(csv[0]).toEqual(HEADER);
    expect(csv).toHaveLength(4);
  });

  test('xlsx has title, period and header before the data', () => {
    const xlsx = buildXlsxRows(journals, '2026-11-01', '2026-11-30');
    expect(xlsx[0]).toEqual(['Daftar Jurnal']);
    expect(xlsx[1][0]).toMatch(/01\/11\/2026 s\.d\. 30\/11\/2026/);
    expect(xlsx[3]).toEqual(HEADER);
  });

  test('pdf html escapes user text', () => {
    const html = buildPdfHtml(journals, '2026-11-01', '2026-11-30');
    expect(html).toContain('Penerimaan &lt;kas&gt;');
    expect(html).not.toContain('<kas>');
    expect(html).toContain('JV-001');
  });

  test('file name carries the period and extension', () => {
    expect(exportFilename('2026-11-01', '2026-11-30', 'xlsx')).toBe('journal-20261101-20261130.xlsx');
  });
});

describe('exportJournals validation', () => {
  const validate = (query) => Joi.compile(exportJournals.query).validate(query);

  test('requires a period', () => {
    expect(validate({}).error).toBeDefined();
    expect(validate({ startDate: '2026-11-01' }).error).toBeDefined();
  });

  test('accepts the same filters as the journal list', () => {
    const { error } = validate({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      status: ['ACTIVE', 'VOID'],
      transactionType: 'DEFAULT',
      source: 'system',
      search: 'kas',
      sortBy: 'transactionDate:asc',
    });
    expect(error).toBeUndefined();
  });

  test('accepts the combined sort used by the list default', () => {
    const { error } = validate({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      sortBy: 'transactionDate:desc,transactionNumber:desc',
    });
    expect(error).toBeUndefined();
  });

  test('rejects an unknown sort key', () => {
    const { error } = validate({ startDate: '2026-11-01', endDate: '2026-11-30', sortBy: 'transactionDate:desc,notes:asc' });
    expect(error).toBeDefined();
  });

  test('rejects a period longer than one year', () => {
    const { error } = validate({ startDate: '2025-01-01', endDate: '2026-11-30' });
    expect(error.message).toMatch(/maksimal adalah 1 tahun/);
  });

  test('rejects an end date before the start date', () => {
    expect(validate({ startDate: '2026-11-30', endDate: '2026-11-01' }).error).toBeDefined();
  });
});
