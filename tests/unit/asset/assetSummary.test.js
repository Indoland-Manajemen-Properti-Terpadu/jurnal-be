const { summarizeAssets } = require('../../../src/modules/asset/asset.summary');

const rows = [
  { _id: 'active', count: 8, cost: 100, accumulated: 20, bookValue: 80 },
  { _id: 'fully_depreciated', count: 2, cost: 30, accumulated: 30, bookValue: 0 },
  { _id: 'pending', count: 3, cost: 50, accumulated: 0, bookValue: 50 },
  { _id: 'disposed', count: 4, cost: 70, accumulated: 70, bookValue: 0 },
];

describe('summarizeAssets', () => {
  test('totals cover active and fully depreciated assets only', () => {
    const { totals } = summarizeAssets(rows);

    expect(totals).toEqual({ totalAcquisitionCost: 130, totalAccumulatedDepreciation: 50, totalNetBookValue: 80 });
  });

  test('ownedCount is the units of the same group as the totals', () => {
    expect(summarizeAssets(rows).ownedCount).toBe(10);
  });

  test('pending assets are reported on their own, not in the totals', () => {
    expect(summarizeAssets(rows).pending).toEqual({ count: 3, cost: 50 });
  });

  test('counts keep every status, and an empty site is all zero', () => {
    expect(summarizeAssets(rows).counts).toEqual({ pending: 3, active: 8, fully_depreciated: 2, disposed: 4 });
    expect(summarizeAssets([])).toEqual({
      totals: { totalAcquisitionCost: 0, totalAccumulatedDepreciation: 0, totalNetBookValue: 0 },
      counts: { pending: 0, active: 0, fully_depreciated: 0, disposed: 0 },
      ownedCount: 0,
      pending: { count: 0, cost: 0 },
    });
  });
});
