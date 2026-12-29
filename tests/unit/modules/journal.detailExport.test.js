const XLSX = require('xlsx');
const {
  journalReport,
  journalRows,
  journalPdf,
  accountReport,
  accountRows,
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
});
