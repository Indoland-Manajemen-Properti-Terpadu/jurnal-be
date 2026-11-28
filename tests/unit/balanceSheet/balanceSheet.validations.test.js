const { getBalanceSheet } = require('../../../src/modules/balanceSheet/balanceSheet.validations');

describe('balance sheet query contract', () => {
  test('accepts the current date query and the legacy as_of alias', () => {
    expect(getBalanceSheet.query.validate({ date: '2026-11-04' }).error).toBeUndefined();
    expect(getBalanceSheet.query.validate({ endDate: '2026-11-04' }).error).toBeUndefined();
    expect(getBalanceSheet.query.validate({ as_of: '2026-11-04' }).error).toBeUndefined();
  });

  test('accepts the legacy comparison date without a separate compare mode', () => {
    const result = getBalanceSheet.query.validate({ as_of: '2026-11-04', compare_as_of: '2026-10-04' });
    expect(result.error).toBeUndefined();
  });

  test('rejects ambiguous or incomplete comparison queries', () => {
    expect(
      getBalanceSheet.query.validate({ as_of: '2026-11-04', compare_as_of: '2026-10-04', compare: 'none' }).error
    ).toBeDefined();
    expect(getBalanceSheet.query.validate({ date: '2026-11-04', compare: 'custom' }).error).toBeDefined();
    expect(getBalanceSheet.query.validate({ compare_as_of: '2026-10-04' }).error).toBeDefined();
  });
});
