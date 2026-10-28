const Joi = require('joi');
const { modelValidate, objectId } = require('./custom.validation');
const { Menu } = require('../models');

const createAdditionalRole = {
  body: Joi.object().keys({
    name: Joi.string().required(),
    description: Joi.string(),
    menuAccessRolePermission: Joi.array()
      .items(
        Joi.object().keys({
          menuId: Joi.string().required().external(modelValidate(Menu, 'menuId')),
          create: Joi.bool(),
          read: Joi.bool(),
          update: Joi.bool(),
          delete: Joi.bool(),
        })
      )
      .required(),
  }),
};

const updateAdditionalRole = {
  params: Joi.object().keys({
    id: Joi.required().custom(objectId),
  }),
  body: Joi.object().keys({
    name: Joi.string().required(),
    description: Joi.string(),
    menuAccessRolePermission: Joi.array()
      .items(
        Joi.object().keys({
          menuId: Joi.string().required().external(modelValidate(Menu, 'menuId')),
          create: Joi.bool(),
          read: Joi.bool(),
          update: Joi.bool(),
          delete: Joi.bool(),
        })
      )
      .required(),
  }),
};

const getAccessRoles = {
  query: Joi.object().keys({
    isDefault: Joi.bool().optional(),
  }),
};

const getAccessRoleDetail = {
  params: Joi.object().keys({
    id: Joi.required().custom(objectId),
  }),
};

const deleteAccessRole = {
  params: Joi.object().keys({
    id: Joi.required().custom(objectId),
  }),
};

module.exports = {
  deleteAccessRole,
  createAdditionalRole,
  updateAdditionalRole,
  getAccessRoles,
  getAccessRoleDetail,
};
