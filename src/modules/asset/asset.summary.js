/**
 * Pure builder of the asset summary (no mongoose, so it can be unit tested). Input: the totals per status.
 * The owned assets are the ones still on the books: active and fully depreciated (their cost stays on the balance
 * sheet until the asset is released). Pending assets (waiting to be activated) and disposed ones are not counted
 * in the totals; pending ones are reported on their own.
 * @param {Array<{_id: string, count: number, cost: number, accumulated: number, bookValue: number}>} rows
 * @returns {{totals: Object, counts: Object, ownedCount: number, pending: {count: number, cost: number}}} raw sums, not rounded
 */
const OWNED_STATUSES = ['active', 'fully_depreciated'];

const summarizeAssets = (rows) => {
  const counts = { pending: 0, active: 0, fully_depreciated: 0, disposed: 0 };
  const totals = { totalAcquisitionCost: 0, totalAccumulatedDepreciation: 0, totalNetBookValue: 0 };
  const pending = { count: 0, cost: 0 };

  rows.forEach((row) => {
    counts[row._id] = row.count;
    if (OWNED_STATUSES.includes(row._id)) {
      totals.totalAcquisitionCost += row.cost;
      totals.totalAccumulatedDepreciation += row.accumulated;
      totals.totalNetBookValue += row.bookValue;
    }
    if (row._id === 'pending') {
      pending.count = row.count;
      pending.cost = row.cost;
    }
  });

  return { totals, counts, ownedCount: OWNED_STATUSES.reduce((sum, status) => sum + counts[status], 0), pending };
};

module.exports = { OWNED_STATUSES, summarizeAssets };
