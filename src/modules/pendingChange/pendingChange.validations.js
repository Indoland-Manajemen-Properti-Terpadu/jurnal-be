const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { PENDING_CHANGE_TYPE, PENDING_CHANGE_STATUS } = require('./pendingChange.constant');

module.exports.getPendingChanges = {
  query: Joi.object().keys({
    type: Joi.string().valid(...Object.values(PENDING_CHANGE_TYPE)),
    status: Joi.string().valid(...Object.values(PENDING_CHANGE_STATUS)),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
    sortBy: Joi.string().trim().default('createdAt'),
    sortOrder: Joi.string().valid('asc', 'desc').default('desc'),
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
  }),
};
