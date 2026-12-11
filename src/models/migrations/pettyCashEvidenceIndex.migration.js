const logger = require('../../config/logger');
const { PettyCashEvidence } = require('../../modules/pettyCash/pettyCashEvidence.model');

/** Ensure the cross-module evidence lock is enforced by MongoDB before requests are served. */
const migrate = async () => {
  await PettyCashEvidence.createIndexes();
  logger.info('Petty cash evidence indexes ready');
};

module.exports = { migrate };
