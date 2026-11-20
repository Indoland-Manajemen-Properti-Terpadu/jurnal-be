const { installmentsDue, lastDayOf } = require('../../../src/modules/asset/asset.depreciation');
const { calendarSchedule, disposalFigures } = require('../../../src/modules/asset/asset.calculator');

const base = {
  acquisitionDate: '2000-06-15',
  depreciationStartDate: '2001-01-01',
  acquisitionCost: 120000000,
  residualValue: 0,
  usefulLifeYears: 10,
  accumulatedDepreciation: 0,
};

describe.each(['straight_line', 'double_declining'])('asset bought 2000, depreciated from 2001, 10 years (%s)', (depreciationMethod) => {
  const asset = { ...base, depreciationMethod };

  test('catching up in 2026 books exactly the 120 months of 2001-2010 and stops', () => {
    const due = installmentsDue(asset, '2026-10');
    expect(due).toHaveLength(120);
    expect(due[0].month).toBe('2001-01');
    expect(due[119].month).toBe('2010-12');
    expect(due.reduce((sum, row) => sum + row.amount, 0)).toBeCloseTo(120000000, 2);
    expect(lastDayOf(due[0].month).toISOString().slice(0, 10)).toBe('2001-01-31');
  });

  test('once fully booked nothing is due any more', () => {
    expect(installmentsDue({ ...asset, accumulatedDepreciation: 120000000 }, '2026-10')).toEqual([]);
  });

  test('nothing is due before the start month', () => {
    expect(installmentsDue(asset, '2000-12')).toEqual([]);
  });

  test('the calendar schedule ends at book value 0 in 2010', () => {
    const rows = calendarSchedule(depreciationMethod, 120000000, 0, 10, '2001-01-01');
    expect(rows[0].year).toBe(2001);
    expect(rows[rows.length - 1]).toMatchObject({ year: 2010, ending: 0 });
  });

  test('disposal in 2026 caps accumulated at cost minus residual (book value 0)', () => {
    const f = disposalFigures(asset, '2026-11-18', 0);
    expect(f.accumulated).toBe(120000000);
    expect(f.bookValue).toBe(0);
    expect(f.catchUp).toBe(120000000);
  });
});
