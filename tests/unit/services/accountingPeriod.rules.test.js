const rules = require('../../../src/modules/accountingPeriod/accountingPeriod.rules');

const close = (over = {}) => ({
  id: 'c1',
  type: 'CLOSE',
  isActive: true,
  name: 'FY2025',
  startDate: '2025-01-01',
  endDate: '2025-12-31',
  ...over,
});
const lock = (over = {}) => ({
  id: 'l1',
  type: 'LOCK',
  isActive: true,
  name: 'Jan',
  startDate: '2026-01-01',
  endDate: '2026-01-31',
  ...over,
});

describe('assertUpdateAllowed', () => {
  test('CLOSE period only takes name and notes', () => {
    expect(() => rules.assertUpdateAllowed(close(), { name: 'x', notes: 'y' })).not.toThrow();
    expect(() => rules.assertUpdateAllowed(close(), { endDate: '2026-01-31' })).toThrow(rules.PeriodRuleError);
    expect(() => rules.assertUpdateAllowed(close(), { isActive: false })).toThrow(/isActive/);
    expect(() => rules.assertUpdateAllowed(close(), { type: 'LOCK' })).toThrow(rules.PeriodRuleError);
  });

  test('LOCK period may change dates but not type, and the range must stay valid', () => {
    expect(() => rules.assertUpdateAllowed(lock(), { endDate: '2026-02-28', isActive: false })).not.toThrow();
    expect(() => rules.assertUpdateAllowed(lock(), { type: 'CLOSE' })).toThrow(/Tipe/);
    expect(() => rules.assertUpdateAllowed(lock(), { endDate: '2025-12-31' })).toThrow(/End date/);
  });
});

describe('affectsCoverage', () => {
  test('only date or reactivation changes need a new overlap check', () => {
    expect(rules.affectsCoverage(lock(), { name: 'x' })).toBe(false);
    expect(rules.affectsCoverage(lock(), { endDate: '2026-01-31' })).toBe(false);
    expect(rules.affectsCoverage(lock(), { endDate: '2026-02-28' })).toBe(true);
    expect(rules.affectsCoverage(lock({ isActive: false }), { isActive: true })).toBe(true);
    expect(rules.affectsCoverage(lock(), { isActive: false })).toBe(false);
  });
});

describe('assertDeleteAllowed', () => {
  test('a CLOSE period cannot be deleted, a LOCK period can', () => {
    expect(() => rules.assertDeleteAllowed(close())).toThrow(/Buka Kembali/);
    expect(() => rules.assertDeleteAllowed(lock())).not.toThrow();
  });
});

describe('assertReopenAllowed', () => {
  const fy25 = close();
  const fy26 = close({ id: 'c2', name: 'FY2026', startDate: '2026-01-01', endDate: '2026-12-31' });

  test('the latest CLOSE period can be reopened', () => {
    expect(() => rules.assertReopenAllowed(fy26, [fy25, fy26])).not.toThrow();
    expect(() => rules.assertReopenAllowed(fy25, [fy25])).not.toThrow();
  });

  test('an earlier CLOSE period is refused and the later one is named', () => {
    expect(() => rules.assertReopenAllowed(fy25, [fy25, fy26])).toThrow(/FY2026/);
  });

  test('LOCK and inactive periods are refused', () => {
    expect(() => rules.assertReopenAllowed(lock(), [])).toThrow(/Tutup Buku/);
    expect(() => rules.assertReopenAllowed(close({ isActive: false }), [])).toThrow(/tidak aktif/);
  });
});
