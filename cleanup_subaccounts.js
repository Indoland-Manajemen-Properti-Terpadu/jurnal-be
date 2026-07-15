const mongoose = require('mongoose');
const { Account } = require('./src/modules/account/account.model');
const { CategoryAccount } = require('./src/modules/categoryAccount/categoryAccount.model');
const { Site } = require('./src/models/site.model');
const config = require('./src/config/config');

const cleanupSubAccounts = async () => {
  try {
    await mongoose.connect(config.mongoose.url, config.mongoose.options);
    console.log('Connected to MongoDB.');

    // Find all master accounts that have sub-accounts
    const masterAccounts = await Account.find({ level: 'master', 'subAccount.0': { $exists: true } }).populate('subAccount');
    let fixedCount = 0;

    for (const master of masterAccounts) {
      const masterSiteStr = master.site ? master.site.toString() : null;
      if (!masterSiteStr) continue;

      let hasMismatchedSub = false;
      const validSubAccountIds = [];

      for (const sub of master.subAccount) {
        if (!sub) continue;
        const subSiteStr = sub.site ? sub.site.toString() : null;
        
        if (subSiteStr === masterSiteStr) {
          validSubAccountIds.push(sub._id);
        } else {
          hasMismatchedSub = true;
        }
      }

      if (hasMismatchedSub) {
        master.subAccount = validSubAccountIds;
        await master.save();
        console.log(`Fixed master account: ${master.accountNumber} (${master.name}) for site ${masterSiteStr}`);
        fixedCount++;
      }
    }

    console.log(`\nCleanup finished. Fixed ${fixedCount} master accounts.`);
  } catch (err) {
    console.error('Error during cleanup:', err);
  } finally {
    await mongoose.disconnect();
    process.exit(0);
  }
};

cleanupSubAccounts();
