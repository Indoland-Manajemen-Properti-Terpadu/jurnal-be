/* eslint-disable no-console */
const { Account } = require('../../modules/account/account.model');
const { CategoryAccount } = require('../../modules/categoryAccount/categoryAccount.model');

/**
 * `isBankAndCash` is derived from the category: true exactly for accounts in the Kas & Bank (KB) category.
 * Realigns accounts whose stored flag was set by hand. Safe to run repeatedly.
 */
const migrate = async () => {
  try {
    const bankCategories = await CategoryAccount.find({ categoryID: 'KB' }, '_id').setOptions({ autopopulate: false });
    const bankCategoryIds = bankCategories.map((c) => c._id);
    const filter = { deleted: { $in: [true, false] } };

    const enabled = await Account.updateMany(
      { ...filter, category: { $in: bankCategoryIds }, isBankAndCash: { $ne: true } },
      { $set: { isBankAndCash: true } }
    );
    const disabled = await Account.updateMany(
      { ...filter, category: { $nin: bankCategoryIds }, isBankAndCash: true },
      { $set: { isBankAndCash: false } }
    );

    const total = enabled.modifiedCount + disabled.modifiedCount;
    if (total > 0) console.log(`Migration: realigned isBankAndCash on ${total} accounts.`);
  } catch (e) {
    console.error('Error migrating account isBankAndCash:', e);
  }
};

module.exports = { migrate };
