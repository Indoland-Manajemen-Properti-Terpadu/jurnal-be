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

describe('assertNoOpenPettyCashItems', () => {
  const fund = (over = {}) => ({
    fund: { id: 'f1', code: 'KK-001', name: 'Kas Kecil Kasir' },
    vouchers: [],
    advances: [],
    ...over,
  });

  test('passes when the check has no open items', () => {
    expect(() => rules.assertNoOpenPettyCashItems({ date: '2026-12-31', hasOpenItems: false, funds: [] })).not.toThrow();
    expect(() => rules.assertNoOpenPettyCashItems(undefined)).not.toThrow();
  });

  test('rejects with the funds and counts of vouchers and advances that are still open', () => {
    const check = {
      date: '2026-12-31',
      hasOpenItems: true,
      funds: [
        fund({ vouchers: [{ id: 'v1' }, { id: 'v2' }] }),
        fund({ fund: { id: 'f2', code: 'KK-002', name: 'Kas Kecil BP' }, advances: [{ id: 'a1' }] }),
      ],
    };
    expect(() => rules.assertNoOpenPettyCashItems(check)).toThrow(rules.PeriodRuleError);
    expect(() => rules.assertNoOpenPettyCashItems(check)).toThrow(
      /2026-12-31.*KK-001.*2 voucher belum diganti.*KK-002.*1 kasbon belum selesai/
    );
  });
});

describe('assertCloseDatesAllowed', () => {
  const now = new Date(2026, 10, 12, 15, 30); // 12 Nov 2026, afternoon

  test('accepts a range that ends today or earlier and spans at most one year', () => {
    expect(() =>
      rules.assertCloseDatesAllowed({ startDate: new Date(2026, 0, 1), endDate: new Date(2026, 9, 31) }, now)
    ).not.toThrow();
    expect(() =>
      rules.assertCloseDatesAllowed({ startDate: new Date(2026, 10, 1), endDate: new Date(2026, 10, 12) }, now)
    ).not.toThrow();
  });

  test('rejects an end date after today', () => {
    const run = () =>
      rules.assertCloseDatesAllowed({ startDate: new Date(2027, 0, 1), endDate: new Date(2027, 0, 31) }, now);
    expect(run).toThrow(rules.PeriodRuleError);
    expect(run).toThrow(/31\/01\/2027 melewati hari ini \(12\/11\/2026\)/);
    expect(() =>
      rules.assertCloseDatesAllowed({ startDate: new Date(2026, 10, 1), endDate: new Date(2026, 10, 13) }, now)
    ).toThrow(rules.PeriodRuleError);
  });

  test('rejects a range longer than one year, naming the latest end date', () => {
    const run = () =>
      rules.assertCloseDatesAllowed({ startDate: new Date(2024, 0, 1), endDate: new Date(2025, 11, 31) }, now);
    expect(run).toThrow(rules.PeriodRuleError);
    expect(run).toThrow(/maksimal 1 tahun.*paling lambat 01\/01\/2025/);
  });
});

describe('getPeriodStatus', () => {
  test('deleted wins over everything, a reopened CLOSE is REOPENED, else active flag', () => {
    expect(rules.getPeriodStatus(lock({ deleted: true }))).toBe('DELETED');
    expect(rules.getPeriodStatus(lock({ deleted: true, isActive: false }))).toBe('DELETED');
    expect(rules.getPeriodStatus(close({ isActive: false, reopenedAt: new Date() }))).toBe('REOPENED');
    expect(rules.getPeriodStatus(lock())).toBe('ACTIVE');
    expect(rules.getPeriodStatus(lock({ isActive: false }))).toBe('INACTIVE');
  });
});

describe('buildUpdateActivities', () => {
  const at = new Date('2026-11-16T00:00:00Z');
  const base = lock({ name: 'QA Kunci Uji', startDate: new Date('2025-01-01'), endDate: new Date('2025-01-31') });

  test('a date change is one UPDATE entry with from/to', () => {
    const entries = rules.buildUpdateActivities(base, { endDate: '2025-02-28' }, 'u1', at);
    expect(entries).toEqual([
      {
        action: 'UPDATE',
        performedBy: 'u1',
        performedAt: at,
        changes: [{ field: 'endDate', from: base.endDate, to: '2025-02-28' }],
      },
    ]);
  });

  test('unchanged values (same day in another format) leave no entry', () => {
    expect(rules.buildUpdateActivities(base, { startDate: '2025-01-01', name: 'QA Kunci Uji' }, 'u1', at)).toEqual([]);
    expect(rules.buildUpdateActivities(base, { isActive: true }, 'u1', at)).toEqual([]);
  });

  test('switching the lock off and on is recorded as DEACTIVATE / ACTIVATE', () => {
    expect(rules.buildUpdateActivities(base, { isActive: false }, 'u1', at)).toEqual([
      { action: 'DEACTIVATE', performedBy: 'u1', performedAt: at, changes: [] },
    ]);
    expect(rules.buildUpdateActivities({ ...base, isActive: false }, { isActive: true }, 'u2', at)).toEqual([
      { action: 'ACTIVATE', performedBy: 'u2', performedAt: at, changes: [] },
    ]);
  });

  test('edit and deactivate in one PATCH give two entries', () => {
    const entries = rules.buildUpdateActivities(base, { name: 'Baru', isActive: false }, 'u1', at);
    expect(entries.map((e) => e.action)).toEqual(['UPDATE', 'DEACTIVATE']);
    expect(entries[0].changes).toEqual([{ field: 'name', from: 'QA Kunci Uji', to: 'Baru' }]);
  });
});
