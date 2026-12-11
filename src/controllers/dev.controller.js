// Compatibility alias: the old reset must enforce the same scope and guards as Settings.
const { resetTransactions } = require('../modules/transactionReset/transactionReset.controller');

module.exports = { resetData: resetTransactions };
