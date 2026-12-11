/* eslint-disable no-console */
const config = require('../../config/config');
const { BankMaster } = require('../../modules/bankMaster/bankMaster.model');

const BANKS = [
  { name: 'Bank Central Asia (BCA)', code: 'BCA' },
  { name: 'Bank Mandiri', code: 'BMRI' },
  { name: 'Bank Negara Indonesia (BNI)', code: 'BBNI' },
  { name: 'Bank Rakyat Indonesia (BRI)', code: 'BBRI' },
  { name: 'Bank Eximbank Indonesia', code: 'EXIM' },
  { name: 'Bank CIMB Niaga', code: 'BNGA' },
  { name: 'Bank Danamon', code: 'BDMN' },
  { name: 'Bank Permata', code: 'BNLI' },
  { name: 'Bank Panin', code: 'PNBN' },
  { name: 'Bank Syariah Indonesia (BSI)', code: 'BRIS' },
  { name: 'Bank OCBC NISP', code: 'NISP' },
  { name: 'Bank BTN', code: 'BBTN' },
];

const runBankMigration = async () => {
  console.log('Start migration `bank-master`');
  try {
    const count = await BankMaster.countDocuments({});
    if (count > 0) {
      if (config.migration.log) console.log('Skip bank master seed because data already exists');
      return;
    }

    await BankMaster.insertMany(BANKS);
    if (config.migration.log) console.log(`Seeded ${BANKS.length} bank master records`);
  } catch (e) {
    if (config.migration.log) console.error('Error migrating `bank-master`:', e);
  }
  console.log('End migration `bank-master`');
};

const migrate = async () => runBankMigration();

module.exports = { runBankMigration, migrate };
