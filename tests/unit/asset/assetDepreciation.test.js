const {
  monthIndex,
  monthKey,
  previousMonth,
  lastDayOf,
  installmentsDue,
  isFullyDepreciated,
} = require('../../../src/modules/asset/asset.depreciation');

const laptop = {
  acquisitionCost: 15000000,
  residualValue: 2000000,
  depreciationMethod: 'straight_line',
  usefulLifeYears: 5,
  accumulatedDepreciation: 0,
  depreciationStartDate: '2024-04-15',
};

describe('month helpers', () => {
  test('a month key and its index convert both ways', () => {
    expect(monthKey(monthIndex('2026-11'))).toBe('2026-11');
    expect(monthKey(monthIndex('2026-01'))).toBe('2026-01');
    expect(monthIndex('2026-02') - monthIndex('2026-01')).toBe(1);
  });

  test('the previous month rolls back over a year', () => {
    expect(previousMonth('2026-11-17')).toBe('2026-10');
    expect(previousMonth('2026-01-05')).toBe('2025-12');
  });

  test('a month is booked on its last day', () => {
    expect(lastDayOf('2026-02').toISOString().slice(0, 10)).toBe('2026-02-28');
    expect(lastDayOf('2024-02').toISOString().slice(0, 10)).toBe('2024-02-29');
    expect(lastDayOf('2026-12').toISOString().slice(0, 10)).toBe('2026-12-31');
  });
});

describe('installmentsDue', () => {
  test('books every month from the start month up to the given month', () => {
    // Apr 2024 .. Oct 2026 is 31 months of 216,666 (whole rupiah)
    const due = installmentsDue(laptop, '2026-10');

    expect(due).toHaveLength(31);
    expect(due[0]).toEqual({ month: '2024-04', amount: 216666 });
    expect(due[30].month).toBe('2026-10');
    expect(due.reduce((sum, row) => sum + row.amount, 0)).toBe(31 * 216666);
  });

  test('nothing is due before the start month', () => {
    expect(installmentsDue(laptop, '2024-03')).toEqual([]);
  });

  test('what is booked already is not booked again', () => {
    const booked = { ...laptop, accumulatedDepreciation: 216666.67 * 30 };
    const due = installmentsDue(booked, '2026-10');

    // 30 months are booked with cents (as before PRO-191), so only October is left and it brings the total back to
    // whole rupiah; booking again gives nothing
    expect(due.map((row) => row.month)).toEqual(['2026-10']);
    expect(booked.accumulatedDepreciation + due[0].amount).toBeCloseTo(31 * 216666, 2);
    expect(installmentsDue({ ...laptop, accumulatedDepreciation: 216666.67 * 31 }, '2026-10')).toEqual([]);
  });

  test('depreciation booked before activation covers the first months and the next month takes the difference', () => {
    const due = installmentsDue({ ...laptop, accumulatedDepreciation: 216666.67 * 2 + 100000 }, '2024-07');

    expect(due.map((row) => row.month)).toEqual(['2024-06', '2024-07']);
    expect(due[0].amount).toBeCloseTo(3 * 216666 - (216666.67 * 2 + 100000), 2);
    expect(due[1].amount).toBe(216666);
  });

  test('never goes past cost minus residual, and the last month takes the rounding', () => {
    const due = installmentsDue(laptop, '2040-12');
    const total = due.reduce((sum, row) => sum + row.amount, 0);

    expect(due).toHaveLength(60);
    expect(total).toBeCloseTo(13000000, 2);
    expect(due[59].month).toBe('2029-03');
  });

  test('an asset that is not depreciated has nothing due', () => {
    expect(installmentsDue({ ...laptop, depreciationMethod: 'none' }, '2026-10')).toEqual([]);
    expect(installmentsDue({ ...laptop, usefulLifeYears: 0 }, '2026-10')).toEqual([]);
  });

  test('acquired in 2000, depreciation started in 2005 for 5 years: all 60 months are due in 2026', () => {
    const old = {
      ...laptop,
      acquisitionDate: '2000-01-15',
      depreciationStartDate: '2005-01-01',
      accumulatedDepreciation: 0,
    };
    const due = installmentsDue(old, '2026-10');

    expect(due).toHaveLength(60);
    expect(due[0].month).toBe('2005-01');
    expect(due[59].month).toBe('2009-12');
  });
});

describe('historical asset status', () => {
  test('a 2014 asset with four years of depreciation and no residual value is fully depreciated in 2026', () => {
    const asset = {
      acquisitionDate: '2014-01-15',
      acquisitionCost: 12000000,
      residualValue: 0,
      depreciationMethod: 'straight_line',
      usefulLifeYears: 4,
      accumulatedDepreciation: 12000000,
    };

    expect(installmentsDue(asset, '2026-11')).toEqual([]);
    expect(isFullyDepreciated(asset)).toBe(true);
    expect(asset.acquisitionCost - asset.accumulatedDepreciation).toBe(0);
    expect(isFullyDepreciated({ ...asset, accumulatedDepreciation: 11999999 })).toBe(false);
  });

  test('a residual value remains the book value after full depreciation', () => {
    const asset = {
      acquisitionCost: 12000000,
      residualValue: 2000000,
      depreciationMethod: 'straight_line',
      usefulLifeYears: 4,
      accumulatedDepreciation: 10000000,
    };

    expect(isFullyDepreciated(asset)).toBe(true);
    expect(asset.acquisitionCost - asset.accumulatedDepreciation).toBe(2000000);
  });
});
