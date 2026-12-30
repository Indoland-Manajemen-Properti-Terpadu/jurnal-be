const { monthlyScheduleForAsset } = require('./asset.calculator');

/**
 * Pure helpers of the monthly depreciation posting (no mongoose, so they can be unit tested).
 * Months are `YYYY-MM` in the app's calendar. The first month of an asset is the month of its depreciation start date.
 */

const round = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

/** Months since year 0 of a `YYYY-MM` key or a date (UTC, so the month does not shift with the server's time zone). */
const monthIndex = (value) => {
  if (typeof value === 'string' && /^\d{4}-\d{2}$/.test(value)) {
    const [year, month] = value.split('-').map(Number);
    return year * 12 + month - 1;
  }
  const date = new Date(value);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
};

const monthKey = (index) => `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;

/**
 * First day of the month an asset starts being depreciated when no start date is given: the month it was acquired in up
 * to the 15th, the next month after that. Shared by the form activation and the import so both book the same months.
 */
const defaultDepreciationStart = (acquisitionDate) => {
  const date = new Date(acquisitionDate);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + (date.getUTCDate() > 15 ? 1 : 0), 1));
};

/** The month before `today` (`YYYY-MM-DD`): the last month that is over, so its depreciation can be booked. */
const previousMonth = (today) => monthKey(monthIndex(today.slice(0, 7)) - 1);

/** An asset is fully depreciated when its booked amount reaches cost less residual value. */
const isFullyDepreciated = (asset) => {
  const depreciable = round((asset.acquisitionCost || 0) - (asset.residualValue || 0));
  return (
    asset.depreciationMethod !== 'none' &&
    asset.usefulLifeYears > 0 &&
    depreciable > 0 &&
    round(asset.accumulatedDepreciation || 0) >= depreciable
  );
};

/** Last day of a `YYYY-MM` month, as the date the month's depreciation journal is booked on. */
const lastDayOf = (month) => {
  const index = monthIndex(month);
  return new Date(Date.UTC(Math.floor(index / 12), (index % 12) + 1, 0));
};

/**
 * The monthly depreciation that is due but not booked yet, up to and including `upTo`. What is booked is the asset's
 * `accumulatedDepreciation` (it includes depreciation booked before the asset was activated here), so a month that
 * the accumulated amount already covers is skipped and the first month beyond it takes only the difference.
 * @param {Object} asset - acquisitionCost, residualValue, depreciationMethod, usefulLifeYears, accumulatedDepreciation, depreciationStartDate, acquisitionDate
 * @param {string} upTo - `YYYY-MM`
 * @returns {Array<{month: string, amount: number}>}
 */
const installmentsDue = (asset, upTo) => {
  if (asset.depreciationMethod === 'none' || !(asset.usefulLifeYears > 0)) return [];
  const customRemainder = asset.depreciationRemainderMonths != null && asset.depreciationRemainderStartDate;
  const monthly = monthlyScheduleForAsset(asset);
  const first = monthIndex(
    customRemainder ? asset.depreciationRemainderStartDate : asset.depreciationStartDate || asset.acquisitionDate
  );
  const last = monthIndex(upTo);

  const due = [];
  let booked = asset.accumulatedDepreciation || 0;
  let scheduled = customRemainder ? asset.openingAccumulatedDepreciation || 0 : 0;
  for (let i = 0; i < monthly.length && first + i <= last; i += 1) {
    scheduled = round(scheduled + monthly[i]);
    if (scheduled > booked) {
      due.push({ month: monthKey(first + i), amount: round(scheduled - booked) });
      booked = scheduled;
    }
  }
  return due;
};

module.exports = {
  monthIndex,
  monthKey,
  defaultDepreciationStart,
  previousMonth,
  lastDayOf,
  installmentsDue,
  isFullyDepreciated,
};
