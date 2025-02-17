/* eslint-disable no-plusplus */
/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
// const config = require('../../config/config');
const { chain } = require('lodash');
const { Site } = require('../site.model');
const { JournalTransaction } = require('../../modules/journal/journal.model');
const { Config } = require('../../modules/config').model;

const { TAX_RATE, TRANSACTION_NUMBER_COUNT, TRANSACTION_NUMBER_COUNT_EXPENSE } = require('../../constant/config');

// console.log(transactionNumbers);
// eslint-disable-next-line no-inner-declarations
function longestConsecutiveSequence(arr) {
  if (arr.length === 0) return 0;

  const numSet = new Set(arr);
  let longestStreak = 0;

  for (const num of numSet) {
    // Check if num is the start of a sequence
    if (!numSet.has(num - 1)) {
      let currentNum = num;
      let currentStreak = 1;

      while (numSet.has(currentNum + 1)) {
        currentNum += 1;
        currentStreak += 1;
      }

      longestStreak = Math.max(longestStreak, currentStreak);
    }
  }

  return longestStreak;
}

const migrate = async () => {
  const sites = await Site.find();

  const fConfigSites = await Promise.all(sites.map(async (s) => ({ configs: await Config.find({ site: s.id }), site: s })));
  fConfigSites.forEach(async ({ configs, site }) => {
    const TAX_RATE_CONF = configs.find((cfg) => cfg.name === TAX_RATE.name);
    if (TAX_RATE_CONF) {
      // eslint-disable-next-line eqeqeq
      // if (TAX_RATE_CONF.value !== TAX_RATE.value.toString()) {
      //   console.log('Updating config', `${TAX_RATE.name}=${TAX_RATE.value}`, 'to', site.name);
      //   TAX_RATE_CONF.value = TAX_RATE.value;
      //   await TAX_RATE_CONF.save();
      // }
    } else {
      console.log('Adding config', `${TAX_RATE.name}=${TAX_RATE.value}`, 'to', site.name);
      await Config.create({ ...TAX_RATE, site: site.id });
    }

    //
    const TRANSACTION_NUMBER_COUNT_CONF = configs.find((cfg) => cfg.name === TRANSACTION_NUMBER_COUNT.name);
    const TRANSACTION_NUMBER_COUNT_EXPENSE_CONF = configs.find((cfg) => cfg.name === TRANSACTION_NUMBER_COUNT_EXPENSE.name);
    const transactions = await JournalTransaction.find({ site: site.id });

    const trxNoDefault = chain(transactions)
      .filter((t) => t.transactionType === 'DEFAULT' && t.transactionNumber !== 0)
      .sortBy((t) => t.transactionNumber)
      .map((t) => t.transactionNumber)
      .value();
    const trxNoExpense = chain(transactions)
      .filter((t) => t.transactionType === 'EXPENSE' && t.transactionNumber !== 0)
      .sortBy((t) => t.transactionNumber)
      .map((t) => t.transactionNumber)
      .value();
    console.log('trxNoDefault', trxNoDefault);
    console.log('trxNoExpense', trxNoExpense);
    const consecutiveSeq = longestConsecutiveSequence(trxNoDefault) + 1;
    const consecutiveSeqExpense = longestConsecutiveSequence(trxNoExpense) + 1;
    const TNC = {
      name: TRANSACTION_NUMBER_COUNT.name,
      value: consecutiveSeq || TRANSACTION_NUMBER_COUNT.value,
    };
    const TNCE = {
      name: TRANSACTION_NUMBER_COUNT_EXPENSE.name,
      value: consecutiveSeqExpense || TRANSACTION_NUMBER_COUNT_EXPENSE.value,
    };
    console.log('consecutiveSeq', TNC);
    if (TRANSACTION_NUMBER_COUNT_CONF) {
      // eslint-disable-next-line eqeqeq
      if (TRANSACTION_NUMBER_COUNT_CONF.value !== TNC.value.toString()) {
        console.log(
          'Updating config',
          `${TRANSACTION_NUMBER_COUNT.name}=${consecutiveSeq || TRANSACTION_NUMBER_COUNT.value}`,
          'to',
          site.name
        );
        TRANSACTION_NUMBER_COUNT_CONF.value = TNC.value;
        await TRANSACTION_NUMBER_COUNT_CONF.save();
      }
    } else {
      console.log(
        'Adding config',
        `${TRANSACTION_NUMBER_COUNT.name}=${consecutiveSeq || TRANSACTION_NUMBER_COUNT.value}`,
        'to',
        site.name
      );
      await Config.create({ ...TNC, site: site.id });
    }
    console.log('consecutiveSeqExpense', TNCE);
    if (TRANSACTION_NUMBER_COUNT_EXPENSE_CONF) {
      // eslint-disable-next-line eqeqeq
      if (TRANSACTION_NUMBER_COUNT_EXPENSE_CONF.value !== TNCE.value.toString()) {
        console.log(
          'Updating config',
          `${TRANSACTION_NUMBER_COUNT_EXPENSE.name}=${consecutiveSeq || TRANSACTION_NUMBER_COUNT_EXPENSE.value}`,
          'to',
          site.name
        );
        TRANSACTION_NUMBER_COUNT_EXPENSE_CONF.value = TNC.value;
        await TRANSACTION_NUMBER_COUNT_EXPENSE_CONF.save();
      }
    } else {
      console.log(
        'Adding config',
        `${TRANSACTION_NUMBER_COUNT_EXPENSE.name}=${consecutiveSeq || TRANSACTION_NUMBER_COUNT_EXPENSE.value}`,
        'to',
        site.name
      );
      await Config.create({ ...TNCE, site: site.id });
    }
  });
};

module.exports = { migrate };
