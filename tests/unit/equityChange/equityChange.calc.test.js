// puppeteer cannot load under Jest; the PDF itself is not tested here
jest.mock('../../../src/utils/htmlToPdf', () => ({ htmlToPdf: jest.fn() }));

const { buildEquityChange } = require('../../../src/modules/equityChange/equityChange.calc');
const { sheetRows } = require('../../../src/modules/equityChange/equityChange.export');

const cat = (categoryID, isDebit) => ({ categoryID, isDebit });
const acc = (id, accountNumber, category, extra = {}) => ({ _id: id, accountNumber, name: id, category, ...extra });
const map = (obj) => new Map(Object.entries(obj));

const accounts = [
  acc('cash', '1-10001', cat('KB', true)),
  acc('opening', '3-10000', cat('EKU', false)),
  acc('reserveHead', '3-20000', cat('EKU', false), { subAccount: ['reserve', 'prive'] }),
  acc('reserve', '3-20001', cat('EKU', false)),
  acc('prive', '3-20002', cat('EKU', false), { isContra: true }),
  acc('retained', '3-30000', cat('EKU', false)),
  acc('rev', '4-10001', cat('PDP', false)),
  acc('opex', '6-10001', cat('BOP', true)),
];
// before the period: capital 1000, reserve 300, prive 50, a closed profit of 200 and an unclosed profit of 70
const openingById = map({
  opening: { debit: 0, credit: 1000 },
  reserve: { debit: 0, credit: 300 },
  prive: { debit: 50, credit: 0 },
  retained: { debit: 0, credit: 200 },
  rev: { debit: 0, credit: 170 },
  opex: { debit: 100, credit: 0 },
});
// in the period: profit 900 - 400 = 500, capital injection 250, prive 30
const periodById = map({
  rev: { debit: 0, credit: 900 },
  opex: { debit: 400, credit: 0 },
  reserve: { debit: 0, credit: 250 },
  prive: { debit: 30, credit: 0 },
});

describe('equityChange.calc', () => {
  const result = buildEquityChange({ accounts, openingById, periodById });
  const opening = (id) => result.opening.accounts.find((e) => e.account.id === id);

  test('lists only equity accounts with their opening balance (credit - debit), heads rolled up', () => {
    expect(result.opening.accounts.map((e) => e.account.accountNumber)).toEqual([
      '3-10000',
      '3-20000',
      '3-20001',
      '3-20002',
      '3-30000',
    ]);
    expect(opening('prive').amount).toBe(-50);
    expect(opening('reserveHead').amount).toBe(250);
    expect(opening('reserveHead').account).toMatchObject({ isHead: true, isPostable: false, normalBalance: 'credit' });
  });

  test('opening total counts every posting once and adds the unclosed profit of earlier periods', () => {
    expect(result.opening.priorProfit).toBe(70);
    expect(result.opening.total).toBe(1000 + 300 - 50 + 200 + 70);
  });

  test('profit, equity postings of the period and the closing equity', () => {
    expect(result.profit).toBe(500);
    expect(result.movements.accounts.map((e) => [e.account.id, e.amount])).toEqual([
      ['reserve', 250],
      ['prive', -30],
    ]);
    expect(result.movements.total).toBe(220);
    expect(result.closing).toBe(1520 + 500 + 220);
  });

  test('export rows follow the sheet: opening, profit, movements, closing', () => {
    const rows = sheetRows({ ...result, startDate: '2026-01-01', endDate: '2026-12-31' });
    expect(rows[0]).toMatchObject({ kind: 'section', name: 'Ekuitas Awal Periode' });
    expect(rows.find((r) => r.name === 'Laba Tahun Berjalan').amount).toBe(500);
    expect(rows[rows.length - 1]).toEqual({ kind: 'total', number: '', name: 'Ekuitas Akhir Periode', amount: 2240 });
  });

  test('no postings: every equity account shows 0 and no movement section', () => {
    const empty = buildEquityChange({ accounts, openingById: new Map(), periodById: new Map() });
    expect(empty.opening.accounts.every((e) => e.amount === 0)).toBe(true);
    expect(empty.movements.accounts).toEqual([]);
    expect(empty.closing).toBe(0);
    expect(sheetRows({ ...empty }).some((r) => r.name.startsWith('Penambahan'))).toBe(false);
  });
});
