/* eslint-disable no-console */
const { Asset } = require('../../modules/asset/asset.model');
const { calendarSchedule } = require('../../modules/asset/asset.calculator');

/**
 * The depreciation schedule used to be numbered "year 1, 2, 3"; it is now by calendar year with the months of each
 * year. Rebuild it for assets whose stored schedule still has the old rows (no `months`). Safe to run again.
 */
const migrate = async () => {
  try {
    const assets = await Asset.collection
      .find({
        usefulLifeYears: { $gt: 0 },
        status: { $in: ['active', 'fully_depreciated', 'disposed'] },
        'schedule.0': { $exists: true },
        'schedule.0.months': { $exists: false },
      })
      .toArray();
    await Promise.all(
      assets.map((asset) =>
        Asset.collection.updateOne(
          { _id: asset._id },
          {
            $set: {
              schedule: calendarSchedule(
                asset.depreciationMethod,
                asset.acquisitionCost,
                asset.residualValue,
                asset.usefulLifeYears,
                asset.depreciationStartDate || asset.acquisitionDate
              ),
            },
          }
        )
      )
    );
    if (assets.length > 0)
      console.log(`Migration: rebuilt the depreciation schedule of ${assets.length} assets by calendar year.`);
  } catch (e) {
    console.error('Error migrating the asset depreciation schedule:', e);
  }
};

module.exports = { migrate };
