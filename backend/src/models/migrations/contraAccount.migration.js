/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
/* eslint-disable no-unused-vars */
const config = require('../../config/config');
const { Account } = require('../../modules/account/account.model');

const accountNumbers = ['1100', '1110', '1360', '1470', '2090', '3020', '4030', '4040', '5100'];

const migrate = async () => {
  try {
    for (const accountNumber of accountNumbers) {
      const f = { accountNumber, isContra: false };
      const eAccount = await Account.findOne(f);
      // ------------------------------------------------------------------
      if (eAccount) {
        eAccount.isContra = true;
        await eAccount.save();
        if (config.migration.log) console.log('Update account:', eAccount.accountNumber);
      }
    }
  } catch (e) {
    console.error('Error migrating `contra account`:', e);
  }
};

module.exports = { migrate };
