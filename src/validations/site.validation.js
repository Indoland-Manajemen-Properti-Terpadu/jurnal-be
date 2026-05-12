const Joi = require('joi');
const { objectId } = require('./custom.validation');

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

const deleteSite = {
  params: Joi.object().keys({
    siteId: Joi.string().custom(objectId).required(),
  }),
};

module.exports = { createSite, getSites, deleteSite };
