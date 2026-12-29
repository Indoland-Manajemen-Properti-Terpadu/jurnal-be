const XLSX = require('xlsx');
const {
  journalReport,
  journalRows,
  journalSheetRows,
  journalPdf,
  accountReport,
  accountRows,
  accountSheetRows,
  accountPdf,
} = require('../../../src/modules/journal/journal.detailExport');
const { formatSheetMoney } = require('../../../src/utils/money');

describe('PRO-197 detail exports', () => {
  test('journal difference keeps cents and totals raw values at site precision', () => {
    const report = journalReport(
      {
        transactionNumber: 45,
        transactionDate: '2026-12-29',
        transactionDetail: [
          { account: { accountNumber: '1101', name: 'Kas' }, debit: 10.005, credit: 0 },
          { account: { accountNumber: '2101', name: 'Utang' }, debit: 0, credit: 10 },
        ],
      },
      3
    );
    expect(report.difference).toBe(0.005);
    expect(journalRows(report).at(-1)[3]).toBe(0.005);
  });

  test('account search totals selected rows but retains ledger running balances', () => {
    const entry = {
      account: { accountNumber: '1101', name: 'Kas' },
      openingBalance: 100,
      transactions: [
        { transactionNumber: 1, description: 'A', debit: 25, credit: 0, balance: 125 },
        { transactionNumber: 2, description: 'B', debit: 0, credit: 12.345, balance: 112.655 },
        { transactionNumber: 3, description: 'A', debit: 0, credit: 2, balance: 110.655 },
      ],
    };
    const report = accountReport(entry, { startDate: '2026-12-01', endDate: '2026-12-31', search: 'B', precision: 3 });
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0].balance).toBe(112.655);
    expect(report.totalDebit).toBe(0);
    expect(report.totalCredit).toBe(12.345);
    expect(accountRows(report).at(-1)).toEqual(['Total', '', '', 0, 12.345, 112.655]);
    expect(accountPdf(report, 'Company')).toContain('112,655');
  });

  test.each([0, 4])('PDF and Excel use site precision %i, keeping journal identifiers as text', (precision) => {
    const report = journalReport(
      {
        transactionNumber: 45,
        transactionDetail: [
          { account: { accountNumber: '1101', name: 'Kas' }, debit: 10.1234, credit: 0 },
          { account: { accountNumber: '2101', name: 'Utang' }, debit: 0, credit: 10 },
        ],
      },
      precision
    );
    const sheet = formatSheetMoney(XLSX.utils.aoa_to_sheet(journalRows(report)), precision);
    expect(sheet.B1.t).toBe('s');
    expect(sheet.D9.z).toBe(precision ? '#,##0.0000' : '#,##0');
    expect(sheet.D9.v).toBe(precision ? 10.1234 : 10);
    expect(journalPdf(report, 'Company')).toContain(precision ? '10,1234' : '10');
  });

  test('journal PDF repeats identity and document details in the table header', () => {
    const report = journalReport(
      {
        transactionNumber: 33085,
        transactionDate: '2026-12-29',
        sourceType: 'SALE',
        sourceId: '6b0c00000000000000000000',
        transactionType: 'DEFAULT',
        referenceNumber: 'INV-33085',
        notes: 'Catatan jurnal',
        transactionDetail: [{ account: { accountNumber: '1-10300', name: 'Persediaan' }, debit: 1, credit: 0 }],
      },
      2
    );
    const pdf = journalPdf(report, 'Company');
    expect(report.sourceDocument).toBe('INV-33085');
    expect(report.type).toBe('Jurnal Umum');
    expect(pdf).toMatch(/<thead>[\s\S]*Company[\s\S]*No\. Jurnal[\s\S]*33085[\s\S]*Dokumen sumber[\s\S]*INV-33085/);
    expect(pdf).toContain('Catatan jurnal');
    expect(pdf).not.toContain('6b0c00000000000000000000');
    expect(journalSheetRows(report)[1][1]).toBeInstanceOf(Date);
  });

  test('account PDF includes account, period, search and opening balance; Excel dates are date cells', () => {
    const report = accountReport(
      {
        account: { accountNumber: '1-10300', name: 'Persediaan' },
        openingBalance: 77321571.18,
        transactions: [
          { transactionDate: '2026-12-29', transactionNumber: 33085, description: 'Stok', balance: 77321571.18 },
        ],
      },
      { startDate: '2026-12-01', endDate: '2026-12-29', search: 'Stok', precision: 2 }
    );
    const pdf = accountPdf(report, 'Company');
    expect(pdf).toMatch(/<thead>[\s\S]*1-10300[\s\S]*Persediaan[\s\S]*Periode[\s\S]*01\/12\/2026/);
    expect(pdf).toContain('Stok');
    expect(pdf).toContain('77.321.571,18');
    const sheet = XLSX.utils.aoa_to_sheet(accountSheetRows(report), { cellDates: true });
    expect(sheet.A7.t).toBe('d');
    expect(accountRows({ ...report, search: '' })[2][1]).toBe('');
  });
});
