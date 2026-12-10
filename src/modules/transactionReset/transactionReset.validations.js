const Joi = require('joi');
const { RESET_CONFIRMATION } = require('./transactionReset.rules');

const resetTransactions = {
  body: Joi.object({ confirmation: Joi.string().valid(RESET_CONFIRMATION).required() }).required(),
  query: Joi.object({}),
};

module.exports = { resetTransactions };
