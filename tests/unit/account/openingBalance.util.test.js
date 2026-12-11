const { buildOpeningBalanceLines, balanceWithEquity } = require('../../../src/modules/account/openingBalance.util');

describe('buildOpeningBalanceLines', () => {
  test('returns one line per non-zero account when balanced', () => {
    const result = buildOpeningBalanceLines([
      { account: 'a', debit: 1000, credit: 0 },
      { account: 'b', debit: 0, credit: 400 },
      { account: 'c', credit: 600 },
      { account: 'd', debit: 0, credit: 0 },
    ]);
    expect(result.lines).toEqual([
      { account: 'a', debit: 1000 },
      { account: 'b', credit: 400 },
      { account: 'c', credit: 600 },
    ]);
    expect(result.totalDebit).toBe(1000);
    expect(result.totalCredit).toBe(1000);
  });

  test('treats float noise as balanced', () => {
    expect(() =>
      buildOpeningBalanceLines([
        { account: 'a', debit: 0.1 },
        { account: 'b', debit: 0.2 },
        { account: 'c', credit: 0.3 },
      ])
    ).not.toThrow();
  });

  test('reports the imbalance as difference instead of throwing', () => {
    const result = buildOpeningBalanceLines([
      { account: 'a', debit: 100 },
      { account: 'b', credit: 99.5 },
    ]);
    expect(result.difference).toBe(0.5);
  });

  test('rejects duplicates, negatives, both sides and empty input', () => {
    expect(() =>
      buildOpeningBalanceLines([
        { account: 'a', debit: 1 },
        { account: 'a', credit: 1 },
      ])
    ).toThrow(/duplikat/);
    expect(() =>
      buildOpeningBalanceLines([
        { account: 'a', debit: -1 },
        { account: 'b', credit: -1 },
      ])
    ).toThrow(/negatif/);
    expect(() => buildOpeningBalanceLines([{ account: 'a', debit: 1, credit: 1 }])).toThrow(/atau kredit/);
    expect(() => buildOpeningBalanceLines([])).toThrow(/kosong/);
    expect(() => buildOpeningBalanceLines([{ account: 'a', debit: 0, credit: 0 }])).toThrow(/kosong/);
  });
});

describe('balanceWithEquity', () => {
  test('credits equity when debits exceed credits', () => {
    expect(balanceWithEquity([{ account: 'a', debit: 100 }], 100, 'eq')).toEqual([
      { account: 'a', debit: 100 },
      { account: 'eq', credit: 100 },
    ]);
  });

  test('debits equity when credits exceed debits', () => {
    expect(balanceWithEquity([{ account: 'a', credit: 70 }], -70, 'eq')).toEqual([
      { account: 'a', credit: 70 },
      { account: 'eq', debit: 70 },
    ]);
  });

  test('merges into an equity line that is already present', () => {
    expect(
      balanceWithEquity(
        [
          { account: 'a', debit: 300 },
          { account: 'eq', credit: 100 },
        ],
        200,
        'eq'
      )
    ).toEqual([
      { account: 'a', debit: 300 },
      { account: 'eq', credit: 300 },
    ]);
  });

  test('is a no-op when balanced', () => {
    const lines = [{ account: 'a', debit: 1 }];
    expect(balanceWithEquity(lines, 0, 'eq')).toBe(lines);
  });
});

test('allowEmpty accepts a reset payload but keeps all input protections', () => {
  expect(buildOpeningBalanceLines([], { allowEmpty: true })).toEqual({
    lines: [],
    totalDebit: 0,
    totalCredit: 0,
    difference: 0,
  });
  expect(buildOpeningBalanceLines([{ account: 'a', debit: 0 }], { allowEmpty: true }).lines).toEqual([]);
  expect(() => buildOpeningBalanceLines([{ account: 'a', debit: -1 }], { allowEmpty: true })).toThrow(/negatif/);
  expect(() => buildOpeningBalanceLines([{ account: 'a', debit: 1, credit: 1 }], { allowEmpty: true })).toThrow(
    /atau kredit/
  );
});
