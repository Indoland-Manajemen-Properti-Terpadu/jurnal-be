const round = (value, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
};

/** Split `total` over `months`; the last month takes the rounding difference. */
const spread = (total, months) => {
  const each = round(total / months);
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
 * Schedule by calendar year. Depreciation starts the month after `startDate`, so the first year is usually partial
 * and the last one too. Each row: the year, how many months of it are depreciated, beginning value, expense,
 * accumulated and ending value.
 */
const calendarSchedule = (method, price, residual, lifeYears, startDate) => {
  const months = monthlySchedule(method, price, residual, lifeYears);
  const first = new Date(startDate);
  // the month after the start date; UTC so the year does not shift with the server's time zone
  const firstMonth = first.getUTCFullYear() * 12 + first.getUTCMonth() + 1;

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

module.exports = { monthlySchedule, calendarSchedule };
