const Joi = require('joi');

const createSite = {
  body: Joi.object().keys({
    name: Joi.string().required(),
    accessKey: Joi.string(),
    external_site_id: Joi.string(),
  }),
};

const getSites = {
  query: Joi.object().keys({
    name: Joi.string(),
    sortBy: Joi.string(),
    limit: Joi.number().integer(),
    page: Joi.number().integer(),
  }),
};

module.exports = { createSite, getSites };
