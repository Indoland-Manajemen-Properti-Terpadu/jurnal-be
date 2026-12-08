const { journalViewOf } = require('../../../src/modules/purchase/purchase.journalView');

describe('journal view of a purchase document', () => {
  const details = new Map([
    ['d1', { account: 'ap', description: 'FKT/1', debit: 0, credit: 1110000.456 }],
    ['d2', { account: 'exp', description: 'FKT/1', debit: 1000000.123, credit: 0 }],
    ['d3', { account: 'vat', description: 'FKT/1', debit: 110000.333, credit: 0 }],
  ]);
  const accounts = new Map([
    ['ap', { accountNumber: '2-10100', name: 'Hutang usaha' }],
    ['exp', { accountNumber: '6-10000', name: 'Beban jasa' }],
    ['vat', { accountNumber: '1-10500', name: 'PPN masukan' }],
  ]);
  const journal = {
    _id: 'j1',
    transactionNumber: 120,
    transactionDate: '2026-11-20',
    status: 'VOID',
    reversedBy: 'j2',
    transactionDetail: ['d1', 'd2', 'd3', 'missing'],
  };

  test('lists the lines with their accounts, debits first, totals rounded to the precision', () => {
    const view = journalViewOf(journal, details, accounts, { role: 'BILL', label: 'Verifikasi faktur' }, 0);
    expect(view).toMatchObject({
      id: 'j1',
      role: 'BILL',
      label: 'Verifikasi faktur',
      transactionNumber: 120,
      status: 'VOID',
      statusLabel: 'Dibatalkan',
      reversedBy: 'j2',
      totalDebit: 1110000,
      totalCredit: 1110000,
    });
    expect(view.lines.map((l) => [l.accountNumber, l.debit, l.credit])).toEqual([
      ['6-10000', 1000000, 0],
      ['1-10500', 110000, 0],
      ['2-10100', 0, 1110000],
    ]);
  });

  test('keeps decimals at precision 2', () => {
    const view = journalViewOf({ ...journal, status: 'ACTIVE', reversedBy: null }, details, accounts, {}, 2);
    expect(view.totalCredit).toBe(1110000.46);
    expect(view.lines[0].debit).toBe(1000000.12);
    expect(view.statusLabel).toBe('Terposting');
    expect(view.reversedBy).toBeNull();
  });
});
