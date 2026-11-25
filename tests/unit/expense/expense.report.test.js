const moment = require('moment-timezone');
const { listPeriods, buildExpenseReport } = require('../../../src/modules/expense/expense.report');

const at = (date) => moment.tz(date, 'Asia/Jakarta');
const account = (id, number, name, category) => ({ id, accountNumber: number, name, category });
const BOP = { id: 'c1', categoryID: 'BOP', name: 'Beban Operasional' };
const BLN = { id: 'c2', categoryID: 'BLN', name: 'Beban Lain' };

describe('listPeriods', () => {
  it('lists every month, also those in between', () => {
    expect(listPeriods(at('2026-01-15'), at('2026-03-02'), 'month').map((p) => p.key)).toEqual([
      '2026-01',
      '2026-02',
      '2026-03',
    ]);
  });

  it('lists quarters and years', () => {
    expect(listPeriods(at('2026-02-01'), at('2026-11-30'), 'quarter').map((p) => p.key)).toEqual([
      '2026-Q1',
      '2026-Q2',
      '2026-Q3',
      '2026-Q4',
    ]);
    expect(listPeriods(at('2025-06-01'), at('2026-01-01'), 'year').map((p) => p.label)).toEqual(['2025', '2026']);
  });
});

describe('buildExpenseReport', () => {
  const periods = listPeriods(at('2026-01-01'), at('2026-02-28'), 'month');
  const accounts = new Map([
    ['a1', account('a1', '6-1001', 'Listrik', BOP)],
    ['a2', account('a2', '6-1002', 'Internet', BOP)],
    ['a3', account('a3', '7-1001', 'Bunga', BLN)],
  ]);

  it('groups by category and account, with a column per period and totals', () => {
    const report = buildExpenseReport({
      rows: [
        { account: 'a1', period: '2026-01', amount: 100 },
        { account: 'a1', period: '2026-02', amount: 50 },
        { account: 'a2', period: '2026-02', amount: 25 },
        { account: 'a3', period: '2026-01', amount: 10 },
      ],
      accounts,
      periods,
      precision: 2,
    });
    expect(report.categories.map((c) => [c.categoryID, c.total])).toEqual([
      ['BLN', 10],
      ['BOP', 175],
    ]);
    const bop = report.categories.find((c) => c.categoryID === 'BOP');
    expect(bop.amounts).toEqual({ '2026-01': 100, '2026-02': 75 });
    expect(bop.accounts.map((a) => [a.name, a.total])).toEqual([
      ['Listrik', 150],
      ['Internet', 25],
    ]);
    expect(report.totals).toEqual({ amounts: { '2026-01': 110, '2026-02': 75 }, total: 185 });
  });

  it('sums raw amounts and rounds the total once, at a precision other than 2', () => {
    const report = buildExpenseReport({
      rows: [
        { account: 'a1', period: '2026-01', amount: 0.4 },
        { account: 'a2', period: '2026-01', amount: 0.4 },
        { account: 'a3', period: '2026-01', amount: 0.4 },
      ],
      accounts,
      periods,
      precision: 0,
    });
    // each row rounds to 0, but together they are 1.2
    expect(report.totals.amounts['2026-01']).toBe(1);
    expect(report.totals.total).toBe(1);
  });

  it('is empty without rows and ignores an account it does not know', () => {
    const report = buildExpenseReport({
      rows: [{ account: 'x', period: '2026-01', amount: 5 }],
      accounts,
      periods,
      precision: 2,
    });
    expect(report.categories).toEqual([]);
    expect(report.totals.total).toBe(0);
  });
});
