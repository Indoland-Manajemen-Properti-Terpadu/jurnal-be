const Joi = require('joi');
const { RESET_SITE_CONFIRMATION } = require('./siteReset.rules');

module.exports.resetSite = {
  body: Joi.object({ confirmation: Joi.string().valid(RESET_SITE_CONFIRMATION).required() }).required(),
  query: Joi.object({}),
};
