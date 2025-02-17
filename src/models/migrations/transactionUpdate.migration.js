/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
/* eslint-disable no-unused-vars */
const config = require('../../config/config');
const { JournalTransactionDetail } = require('../../modules/journal/journalDetail.model');
const { JournalTransaction } = require('../../modules/journal/journal.model');

const migrate = async () => {
  try {
    const transactions = await JournalTransaction.find({ transactionType: null });
    await Promise.all(
      transactions.map(async (e) => {
        e.transactionType = 'DEFAULT';
        if (e.transactionDetail.map((f) => f.transactionType).every((f) => f === 'OPENING_BALANCE'))
          e.transactionType = 'OPENING_BALANCE';
        await e.save();
        return e;
      })
    );
    console.log('Update migration transactions of', transactions.length, 'transactions');
    const transactionDetails = await JournalTransactionDetail.find({ transactionType: null });
    await Promise.all(
      transactionDetails.map(async (e) => {
        e.transactionType = 'DEFAULT';
        if (e.transactionType === 'OPENING_BALANCE') e.transactionType = 'OPENING_BALANCE';
        await e.save();
        return e;
      })
    );
    console.log('Update migration transaction details of', transactionDetails.length, 'transaction details');
  } catch (e) {
    console.error('Error migrating `contra account`:', e);
  }
};

module.exports = { migrate };
