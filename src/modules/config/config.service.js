const { TRANSACTION_NUMBER_COUNT, TRANSACTION_NUMBER_COUNT_EXPENSE } = require('../../constant/config');
const { Config } = require('./config.model');

module.exports.getConfigSiteByName = async (site, configName) => {
  return Config.findOne({ site, name: configName });
};

module.exports.getConfigTransactionNumberCount = async (site) => {
  const config = await this.getConfigSiteByName(site, TRANSACTION_NUMBER_COUNT.name);
  return parseInt(`${config.value || TRANSACTION_NUMBER_COUNT.value || 1}`, 10);
};

module.exports.getConfigTransactionNumberExpenseCount = async (site) => {
  const config = await this.getConfigSiteByName(site, TRANSACTION_NUMBER_COUNT_EXPENSE.name);
  return parseInt(`${config.value || TRANSACTION_NUMBER_COUNT_EXPENSE.value || 1}`, 10);
};
