const mongoose = require('mongoose');
const { Account } = require('./src/modules/account/account.model');
const config = require('./src/config/config');

mongoose.connect(config.mongoose.url, config.mongoose.options).then(async () => {
  const accounts = await Account.find({ level: 'master' }).lean();
  console.log("Total master accounts:", accounts.length);
  
  if (accounts.length > 0) {
    const siteIds = [...new Set(accounts.map(a => a.site?.toString() || 'NONE'))];
    console.log("Sites found in accounts:", siteIds);
    
    if (siteIds[0] !== 'NONE') {
      const filtered = await Account.find({ 
        $and: [
          { site: siteIds[0], level: 'master' },
          { $or: [{ isAllUser: true }] }
        ]
      }).lean();
      console.log(`Accounts for site ${siteIds[0]}:`, filtered.length);
      
      const filteredUndefined = await Account.find({ 
        $and: [
          { site: undefined, level: 'master' },
          { $or: [{ isAllUser: true }] }
        ]
      }).lean();
      console.log(`Accounts for site undefined:`, filteredUndefined.length);
    }
  }
  process.exit(0);
});
