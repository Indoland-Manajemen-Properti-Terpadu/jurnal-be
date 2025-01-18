const Joi = require('joi');

const createSite = {
  body: Joi.object().keys({
    name: Joi.string().required(),
    accessKey: Joi.string(),
  }),
};

const getSite = {
  query: Joi.object().keys({
    name: Joi.string(),
  }),
};

module.exports = { createSite, getSite };
