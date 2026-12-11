const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

module.exports.getNotifications = {
  query: Joi.object().keys({
    limit: Joi.number().integer().min(1).max(50).default(20),
    cursor: Joi.string().custom(objectId),
  }),
};

module.exports.notificationId = {
  params: Joi.object().keys({
    notificationId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.sendTest = {
  body: Joi.object().keys({
    kind: Joi.string().valid('info', 'approval').default('info'),
  }),
};
