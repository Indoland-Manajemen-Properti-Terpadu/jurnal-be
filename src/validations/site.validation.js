const Joi = require('joi');
const { objectId, password } = require('./custom.validation');

const createSite = {
  body: Joi.object().keys({
    name: Joi.string().required(),
    accessKey: Joi.string(),
    external_site_id: Joi.string(),
  }),
};

// a new site must come with its Super Admin, otherwise nobody could ever log in to it
const createManagedSite = {
  body: Joi.object().keys({
    name: Joi.string().trim().required(),
    accessKey: Joi.string().trim(),
    external_site_id: Joi.string().trim(),
    superAdmin: Joi.object()
      .keys({
        name: Joi.string().trim().required(),
        email: Joi.string().trim().email().required(),
        password: Joi.string().required().custom(password),
      })
      .required(),
  }),
};

const getSite = {
  params: Joi.object().keys({
    siteId: Joi.string().custom(objectId).required(),
  }),
};

const updateSite = {
  params: Joi.object().keys({
    siteId: Joi.string().custom(objectId).required(),
  }),
  body: Joi.object()
    .keys({
      name: Joi.string().trim(),
      accessKey: Joi.string().trim().allow(''),
      external_site_id: Joi.string().trim().allow(''),
    })
    .min(1),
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

module.exports = { createSite, createManagedSite, getSite, updateSite, getSites, deleteSite };
