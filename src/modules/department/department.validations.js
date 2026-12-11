const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

const params = Joi.object().keys({ departmentId: Joi.string().custom(objectId).required() });

const createDepartment = {
  body: Joi.object().keys({
    name: Joi.string().trim().max(100).required(),
    code: Joi.string().trim().max(20).allow(''),
    description: Joi.string().trim().max(500).allow(''),
    isActive: Joi.boolean(),
  }),
};

const getDepartments = {
  query: Joi.object().keys({
    search: Joi.string().trim().allow(''),
    isActive: Joi.boolean(),
    sortBy: Joi.string().trim(),
    sortOrder: Joi.string().valid('asc', 'desc'),
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(200),
  }),
};

const getDepartment = { params };

const updateDepartment = {
  params,
  body: Joi.object()
    .keys({
      name: Joi.string().trim().max(100),
      code: Joi.string().trim().max(20).allow(''),
      description: Joi.string().trim().max(500).allow(''),
      isActive: Joi.boolean(),
    })
    .min(1),
};

const deleteDepartment = { params };

module.exports = { createDepartment, getDepartments, getDepartment, updateDepartment, deleteDepartment };
