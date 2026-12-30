const round = (value, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
};

/** Split `total` over `months` in whole rupiah; the last month takes the rounding difference. */
const spread = (total, months) => {
  const each = Math.floor(total / months);
  const amounts = new Array(months).fill(each);
  amounts[months - 1] = round(total - each * (months - 1));
  return amounts;
};

const decliningYearExpense = (bookValue, residual, lifeYears, year) => {
  const expense = round(bookValue * (2 / lifeYears), 0);
  if (bookValue - expense < residual || year >= lifeYears) {
    return Math.max(0, round(bookValue - residual));
  }
  return expense;
};

/**
 * Monthly depreciation amounts for the whole useful life. The total always equals price minus residual.
 * @returns {number[]} one amount per month; empty when the asset is not depreciable
 */
const monthlySchedule = (method, price, residual, lifeYears) => {
  if (method === 'none' || lifeYears <= 0) return [];
  if (method === 'straight_line') return spread(Math.max(0, price - residual), lifeYears * 12);
  if (method !== 'double_declining') return [];

  let schedule = [];
  let bookValue = price;
  for (let year = 1; year <= lifeYears; year += 1) {
    const expense = decliningYearExpense(bookValue, residual, lifeYears, year);
    schedule = schedule.concat(spread(expense, 12));
    bookValue -= expense;
  }
  return schedule;
};

/**
 * Remaining-life schedule for an existing asset being brought into the books. Its current net book value
 * is spread in whole rupiah over the months left in its useful life; the final month absorbs rounding differences.
 */
const remainingMonthlySchedule = (method, bookValue, residual, months, lifeYears) => {
  if (method === 'none' || months <= 0 || lifeYears <= 0) return [];
  const depreciable = Math.max(0, round(bookValue - residual));
  if (method === 'straight_line') return spread(depreciable, months);
  if (method !== 'double_declining') return [];

  let currentBookValue = round(bookValue);
  const schedule = [];
  const annualRate = 2 / lifeYears;
  for (let index = 0; index < months; index += 1) {
    const monthsLeft = months - index;
    const straightLine = Math.floor(Math.max(0, currentBookValue - residual) / monthsLeft);
    const declining = Math.floor((currentBookValue * annualRate) / 12);
    const amount =
      index === months - 1
        ? round(Math.max(0, currentBookValue - residual))
        : Math.min(round(Math.max(0, currentBookValue - residual)), Math.max(straightLine, declining));
    schedule.push(amount);
    currentBookValue = round(currentBookValue - amount);
  }
  return schedule;
};

/** Months since year 0 of a date, in UTC so the month does not shift with the server's time zone. */
const monthIndex = (date) => {
  const d = new Date(date);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
};

/**
 * Schedule by calendar year. Depreciation starts in the month of `startDate` (the date the asset starts being
 * depreciated), so the first year is partial unless that is January, and the last one too. Each row: the year,
 * how many months of it are depreciated, beginning value, expense, accumulated and ending value.
 */
const calendarSchedule = (method, price, residual, lifeYears, startDate) => {
  const months = monthlySchedule(method, price, residual, lifeYears);
  const firstMonth = monthIndex(startDate);

  const byYear = new Map();
  months.forEach((amount, index) => {
    const year = Math.floor((firstMonth + index) / 12);
    const row = byYear.get(year) || { months: 0, expense: 0 };
    row.months += 1;
    row.expense += amount;
    byYear.set(year, row);
  });

  let accumulated = 0;
  return [...byYear.entries()].map(([year, row]) => {
    const beginning = round(price - accumulated);
    const expense = round(row.expense);
    accumulated = round(accumulated + expense);
    return { year, months: row.months, beginning, expense, accumulated, ending: round(price - accumulated) };
  });
};

/** Calendar-year view of a remaining-life schedule, including the pre-import accumulated balance. */
const calendarRemainingSchedule = (method, price, openingAccumulated, residual, lifeYears, monthsLeft, startDate) => {
  const monthly = remainingMonthlySchedule(method, price - openingAccumulated, residual, monthsLeft, lifeYears);
  const firstMonth = monthIndex(startDate);
  const byYear = new Map();
  monthly.forEach((amount, index) => {
    const year = Math.floor((firstMonth + index) / 12);
    const row = byYear.get(year) || { months: 0, expense: 0 };
    row.months += 1;
    row.expense += amount;
    byYear.set(year, row);
  });

  let accumulated = openingAccumulated;
  return [...byYear.entries()].map(([year, row]) => {
    const beginning = round(price - accumulated);
    const expense = round(row.expense);
    accumulated = round(accumulated + expense);
    return { year, months: row.months, beginning, expense, accumulated, ending: round(price - accumulated) };
  });
};

/** The stored remainder fields distinguish legacy assets from a new acquisition schedule. */
const monthlyScheduleForAsset = (asset) => {
  if (asset.depreciationRemainderMonths != null && asset.depreciationRemainderStartDate) {
    return remainingMonthlySchedule(
      asset.depreciationMethod,
      asset.acquisitionCost - (asset.openingAccumulatedDepreciation || 0),
      asset.residualValue,
      asset.depreciationRemainderMonths,
      asset.usefulLifeYears
    );
  }
  return monthlySchedule(asset.depreciationMethod, asset.acquisitionCost, asset.residualValue, asset.usefulLifeYears);
};

/**
 * What disposing an active asset books: depreciation is brought up to the month before the disposal month (the
 * months from the start month on), then the asset leaves at its book value. Shared by the disposal and its preview
 * so the estimate on screen is the figure that gets posted.
 * @param {Object} asset - acquisitionCost, residualValue, depreciationMethod, usefulLifeYears, accumulatedDepreciation, depreciationStartDate, acquisitionDate
 * @param {Date|string} disposalDate
 * @param {number} disposalPrice
 * @returns {{months: number, accumulated: number, catchUp: number, bookValue: number, gainLoss: number, lastMonth: {year: number, month: number}}}
 *   `catchUp` is the depreciation still to book; `gainLoss` is positive for a gain; `lastMonth.month` is 0-11
 */
const disposalFigures = (asset, disposalDate, disposalPrice) => {
  const cost = asset.acquisitionCost;
  const depreciates = asset.depreciationMethod !== 'none';
  const customRemainder = asset.depreciationRemainderMonths != null && asset.depreciationRemainderStartDate;
  const first = monthIndex(
    customRemainder ? asset.depreciationRemainderStartDate : asset.depreciationStartDate || asset.acquisitionDate
  );
  const last = monthIndex(disposalDate) - 1;
  const months = depreciates ? Math.max(0, last - first + 1) : 0;
  const scheduled = monthlyScheduleForAsset(asset)
    .slice(0, months)
    .reduce((sum, amount) => sum + amount, customRemainder ? asset.openingAccumulatedDepreciation || 0 : 0);
  const accumulated = depreciates
    ? Math.min(round(cost - asset.residualValue), Math.max(asset.accumulatedDepreciation, round(scheduled)))
    : 0;
  const bookValue = round(cost - accumulated);
  return {
    months,
    accumulated,
    catchUp: round(accumulated - asset.accumulatedDepreciation),
    bookValue,
    gainLoss: round(disposalPrice - bookValue),
    lastMonth: { year: Math.floor(last / 12), month: ((last % 12) + 12) % 12 },
  };
};

module.exports = {
  monthlySchedule,
  remainingMonthlySchedule,
  monthlyScheduleForAsset,
  calendarSchedule,
  calendarRemainingSchedule,
  disposalFigures,
};
