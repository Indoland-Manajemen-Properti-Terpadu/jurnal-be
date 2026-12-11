/* eslint-disable no-console */
const { PettyCashAdvance } = require('../../modules/pettyCash/pettyCashAdvance.model');
const { ADVANCE_FINAL_STATUSES } = require('../../modules/pettyCash/pettyCash.constant');

/**
 * Fill `sortRank` of cash advances created before it existed, so finished advances are listed last.
 */
const migrate = async () => {
  try {
    const finished = await PettyCashAdvance.updateMany(
      { status: { $in: ADVANCE_FINAL_STATUSES }, sortRank: { $ne: 1 } },
      { $set: { sortRank: 1 } }
    );
    const open = await PettyCashAdvance.updateMany(
      { status: { $nin: ADVANCE_FINAL_STATUSES }, sortRank: { $exists: false } },
      { $set: { sortRank: 0 } }
    );
    if (finished.modifiedCount > 0 || open.modifiedCount > 0) {
      console.log(`Migration: set sortRank on ${finished.modifiedCount + open.modifiedCount} petty cash advances.`);
    }
  } catch (e) {
    console.error('Error migrating petty cash advance sortRank:', e);
  }
};

module.exports = { migrate };
