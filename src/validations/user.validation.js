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
    email: Joi.string().required().email(),
    password: Joi.string().required().custom(password),
    name: Joi.string().required(),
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
      email: Joi.string().email(),
      password: Joi.string().custom(password),
      name: Joi.string(),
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
  changeMyPassword,
  createUser,
  createUserSite,
  updateUserSite,
  getUsers,
  getUser,
  updateUser,
  deleteUser,
};
