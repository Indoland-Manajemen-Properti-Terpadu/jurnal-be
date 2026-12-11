const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { PENDING_CHANGE_TYPE, PENDING_CHANGE_STATUS, EXECUTION_TYPE } = require('./pendingChange.constant');

module.exports.getPendingChanges = {
  query: Joi.object().keys({
    type: Joi.string().valid(...Object.values(PENDING_CHANGE_TYPE)),
    status: Joi.string().valid(...Object.values(PENDING_CHANGE_STATUS)),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
    sortBy: Joi.string().trim().default('createdAt'),
    sortOrder: Joi.string().valid('asc', 'desc').default('desc'),
    includeAutoApproved: Joi.boolean().default(false),
  }),
};

module.exports.approvePendingChange = {
  params: Joi.object().keys({
    pendingChangeId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.approveAllPendingChanges = {
  body: Joi.object().keys({
    type: Joi.string()
      .valid(...Object.values(PENDING_CHANGE_TYPE))
      .required(),
  }),
};

module.exports.getPendingChangesCount = {
  query: Joi.object().keys({
    type: Joi.string().valid(...Object.values(PENDING_CHANGE_TYPE)),
    includeAutoApproved: Joi.boolean().default(false),
  }),
};

module.exports.updatePendingChangeSetting = {
  body: Joi.object().keys({
    autoApproveTypes: Joi.array()
      .items(Joi.string().valid(...Object.values(PENDING_CHANGE_TYPE)))
      .unique()
      .required(),
    executionType: Joi.string()
      .valid(...Object.values(EXECUTION_TYPE))
      .when('autoApproveTypes', {
        is: Joi.array().min(1),
        then: Joi.required(),
        otherwise: Joi.optional().default(EXECUTION_TYPE.IMMEDIATE),
      }),
    scheduledTime: Joi.string()
      .regex(/^([01]\d|2[0-3]):([0-5]\d)$/)
      .allow(null, '')
      .when('executionType', {
        is: EXECUTION_TYPE.SCHEDULED,
        then: Joi.required(),
        otherwise: Joi.optional().default(null),
      })
      .messages({
        'string.pattern.base': 'scheduledTime must be in 24-hour format HH:mm (e.g. 02:00)',
      }),
    hideAutoApproved: Joi.boolean().default(true),
  }),
};
