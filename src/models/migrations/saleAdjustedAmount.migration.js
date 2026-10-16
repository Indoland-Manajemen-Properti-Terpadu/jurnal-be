/* eslint-disable no-console */
const { Sale } = require('../../modules/sale/sale.model');

const migrate = async () => {
  try {
    const headerResult = await Sale.updateMany(
      { $or: [{ adjustedAmount: { $exists: false } }, { adjustedAmount: null }] },
      { $set: { adjustedAmount: 0 } }
    );
    const itemsResult = await Sale.updateMany(
      { items: { $elemMatch: { adjustedAmount: { $exists: false } } } },
      { $set: { 'items.$[elem].adjustedAmount': 0 } },
      { arrayFilters: [{ 'elem.adjustedAmount': { $exists: false } }] }
    );
    if (headerResult.modifiedCount > 0 || itemsResult.modifiedCount > 0) {
      console.log(
        `Migration: Updated adjustedAmount on ${headerResult.modifiedCount} sales and ${itemsResult.modifiedCount} sale items.`
      );
    }
  } catch (e) {
    console.error('Error migrating sale adjustedAmount:', e);
  }
};

module.exports = { migrate };
