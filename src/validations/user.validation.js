const Joi = require('joi');
const { password, objectId, modelValidate } = require('./custom.validation');
const { AccessRole } = require('../models');

/**
 * @unused
 */
const createUser = {
  body: Joi.object().keys({
    email: Joi.string().required().email(),
    password: Joi.string().required().custom(password),
    name: Joi.string().required(),
    role: Joi.string().required().valid('user', 'admin', 'superadmin'),
    site: Joi.required().custom(objectId),
  }),
};

const createUserSite = {
  body: Joi.object().keys({
    source: Joi.string().valid('manual', 'proapps').default('manual'),
    proapps_user_id: Joi.when('source', {
      is: 'proapps',
      then: Joi.string()
        .trim()
        .pattern(/^[1-9]\d*$/)
        .required(),
      otherwise: Joi.any().strip(),
    }),
    email: Joi.when('source', { is: 'proapps', then: Joi.any().strip(), otherwise: Joi.string().trim().email().required() }),
    name: Joi.when('source', { is: 'proapps', then: Joi.any().strip(), otherwise: Joi.string().trim().required() }),
    password: Joi.when('source', {
      is: 'proapps',
      then: Joi.any().strip(),
      otherwise: Joi.string().required().custom(password),
    }),
    accessRole: Joi.array().items(Joi.custom(objectId).external(modelValidate(AccessRole, '_id'))),
  }),
};

const getUsers = {
  query: Joi.object().keys({
    name: Joi.string(),
    role: Joi.string(),
    sortBy: Joi.string(),
    limit: Joi.number().integer(),
    page: Joi.number().integer(),
  }),
};

const getUser = {
  params: Joi.object().keys({
    userId: Joi.string().custom(objectId),
  }),
};

/**
 * @unused
 */
const updateUser = {
  params: Joi.object().keys({
    userId: Joi.required().custom(objectId),
  }),
  body: Joi.object()
    .keys({
      email: Joi.string().email(),
      password: Joi.string().custom(password),
      name: Joi.string(),
    })
    .min(1),
};

const updateUserSite = {
  params: Joi.object().keys({
    userId: Joi.required().custom(objectId),
  }),
  body: Joi.object()
    .keys({
      source: Joi.string().valid('manual', 'proapps'),
      proapps_user_id: Joi.when('source', {
        is: 'proapps',
        then: Joi.string()
          .trim()
          .pattern(/^[1-9]\d*$/)
          .required(),
        otherwise: Joi.any().strip(),
      }),
      email: Joi.when('source', {
        is: 'proapps',
        then: Joi.any().strip(),
        otherwise: Joi.string().trim().email().when('source', { is: 'manual', then: Joi.required() }),
      }),
      password: Joi.when('source', {
        is: 'proapps',
        then: Joi.any().strip(),
        otherwise: Joi.string().custom(password),
      }),
      name: Joi.when('source', {
        is: 'proapps',
        then: Joi.any().strip(),
        otherwise: Joi.string().trim().when('source', { is: 'manual', then: Joi.required() }),
      }),
      isActive: Joi.boolean(),
      accessRole: Joi.array().items(Joi.custom(objectId).external(modelValidate(AccessRole, '_id'))),
    })
    .min(1),
};

const changeMyPassword = {
  body: Joi.object().keys({
    currentPassword: Joi.string().required(),
    newPassword: Joi.string().required().custom(password),
  }),
};

const deleteUser = {
  params: Joi.object().keys({
    userId: Joi.string().custom(objectId),
  }),
};

module.exports = {
  getProappsUsers: {
    query: Joi.object().keys({
      search: Joi.string().trim().max(150).allow(''),
      page: Joi.number().integer().min(1),
      limit: Joi.number().integer().min(1).max(100),
    }),
  },
  getProappsAccess: {
    query: Joi.object().keys({
      external_user_id: Joi.string()
        .trim()
        .pattern(/^[1-9]\d*$/)
        .required(),
      external_site_id: Joi.string().trim().max(100).required(),
    }),
  },
  changeMyPassword,
  createUser,
  createUserSite,
  updateUserSite,
  getUsers,
  getUser,
  updateUser,
  deleteUser,
};
