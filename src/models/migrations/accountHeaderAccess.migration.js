/* eslint-disable no-console */
const { Account } = require('../../modules/account/account.model');

/**
 * A header account (one that has sub accounts) is open to everyone.
 * Opens up header accounts that were restricted while they were standalone. Safe to run repeatedly.
 */
const migrate = async () => {
  try {
    const result = await Account.updateMany(
      {
        deleted: { $in: [true, false] },
        'subAccount.0': { $exists: true },
        $or: [
          { isAllUser: { $ne: true } },
          { 'allowedUsers.0': { $exists: true } },
          { 'allowedRoles.0': { $exists: true } },
        ],
      },
      { $set: { isAllUser: true, allowedUsers: [], allowedRoles: [] } }
    );

    if (result.modifiedCount > 0) console.log(`Migration: opened ${result.modifiedCount} header accounts to all users.`);
  } catch (e) {
    console.error('Error migrating header account access:', e);
  }
};

module.exports = { migrate };
