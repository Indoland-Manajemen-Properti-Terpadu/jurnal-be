const { headPathResolver, accumulateHeadTotals } = require('../../../src/modules/balanceSheet/balanceSheet.calc');
const { roundMoney } = require('../../../src/utils/money');

// 1000 > 1100 > (1110 > 1111, 1112), 1120; 1200 standalone
const accounts = [
  { _id: 'a1000', accountNumber: '1000', name: 'Aset Lancar', subAccount: ['a1100'] },
  { _id: 'a1100', accountNumber: '1100', name: 'Kas dan Bank', subAccount: ['a1110', 'a1120'] },
  { _id: 'a1110', accountNumber: '1110', name: 'Bank', subAccount: ['a1111', 'a1112'] },
  { _id: 'a1111', accountNumber: '1111', name: 'Bank BCA', subAccount: [] },
  { _id: 'a1112', accountNumber: '1112', name: 'Bank Mandiri', subAccount: [] },
  { _id: 'a1120', accountNumber: '1120', name: 'Kas Besar', subAccount: [] },
  { _id: 'a1200', accountNumber: '1200', name: 'Piutang', subAccount: [] },
];
const headPathOf = headPathResolver(accounts);

describe('headPathResolver', () => {
  test('lists every head from the top level down to the direct head', () => {
    expect(headPathOf('a1111').map((h) => h.accountNumber)).toEqual(['1000', '1100', '1110']);
    expect(headPathOf('a1120').map((h) => h.accountNumber)).toEqual(['1000', '1100']);
    expect(headPathOf('a1200')).toEqual([]);
  });
});

describe('accumulateHeadTotals', () => {
  const line = (id, balance, section = 'assets') => ({ section, balance, headPath: headPathOf(id) });

  test('a head subtotal covers the accounts below it at every level', () => {
    const totals = accumulateHeadTotals([line('a1111', 100), line('a1112', 50), line('a1120', 25), line('a1200', 10)]);
    const byNumber = Object.fromEntries(totals.map((t) => [t.accountNumber, t]));
    expect(totals.map((t) => t.accountNumber)).toEqual(['1000', '1100', '1110']);
    expect(byNumber['1110'].balance).toBe(150);
    expect(byNumber['1100'].balance).toBe(175);
    expect(byNumber['1000'].balance).toBe(175);
    expect(byNumber['1000']).toMatchObject({ depth: 0, parentAccountId: null });
    expect(byNumber['1110']).toMatchObject({ depth: 2, parentAccountId: 'a1100' });
  });

  test('revenue and expense lines do not make head subtotals', () => {
    expect(accumulateHeadTotals([line('a1111', 100, 'revenue')])).toEqual([]);
  });

  test('subtotals add up raw balances, rounded only when shown (precision 0)', () => {
    const totals = accumulateHeadTotals([line('a1111', 0.4), line('a1112', 0.4)]);
    const top = totals.find((t) => t.accountNumber === '1000');
    expect(roundMoney(top.balance, 0)).toBe(1);
  });
});
