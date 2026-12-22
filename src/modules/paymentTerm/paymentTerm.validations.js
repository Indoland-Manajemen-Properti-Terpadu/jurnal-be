const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const {
  APPLIES_TO,
  ADVANCE_TYPE,
  BILLING_SPLIT,
  DUE_BASIS,
  PERIOD_UNIT,
  MAINTENANCE_UNIT,
  OPTION_CONTEXT,
  MIN_INSTALLMENTS,
  MIN_PERIODS,
} = require('./paymentTerm.constant');

const paymentTermIdParam = Joi.object().keys({
  paymentTermId: Joi.string().custom(objectId).required(),
});

// types and ranges only; which fields are required for the chosen mechanism is checked by paymentTerm.rules.js
const termFields = {
  name: Joi.string().trim().max(150),
  appliesTo: Joi.string().valid(...Object.values(APPLIES_TO)),
  description: Joi.string().trim().allow('', null),
  usageExample: Joi.string().trim().allow('', null),
  advanceType: Joi.string().valid(...Object.values(ADVANCE_TYPE)),
  billingSplit: Joi.string().valid(...Object.values(BILLING_SPLIT)),
  hasDueTerm: Joi.boolean(),
  dueBasis: Joi.string().valid(...Object.values(DUE_BASIS)),
  hasRetention: Joi.boolean(),
  defaultAdvancePercent: Joi.number().min(0).max(100).allow(null),
  defaultGoodsInstallments: Joi.number().integer().min(2).max(24).allow(null),
  defaultInstallments: Joi.number().integer().min(MIN_INSTALLMENTS).allow(null),
  advanceOutsideInstallments: Joi.boolean(),
  defaultDueDays: Joi.number().integer().min(0).allow(null),
  periodUnit: Joi.string()
    .valid(...Object.values(PERIOD_UNIT))
    .allow(null),
  defaultPeriods: Joi.number().integer().min(MIN_PERIODS).allow(null),
  defaultRetentionPercent: Joi.number().min(0).max(100).allow(null),
  defaultMaintenanceMonths: Joi.number().integer().min(0).allow(null),
  defaultMaintenanceDuration: Joi.number().integer().min(0).allow(null),
  defaultMaintenanceUnit: Joi.string()
    .valid(...Object.values(MAINTENANCE_UNIT))
    .allow(null),
  isActive: Joi.boolean(),
  // legacy: due days of the old form, read as defaultDueDays
  days: Joi.number().integer().min(0),
};

module.exports.createPaymentTerm = {
  body: Joi.object().keys({ ...termFields, name: termFields.name.required() }),
};

module.exports.updatePaymentTerm = {
  params: paymentTermIdParam,
  body: Joi.object().keys(termFields).min(1),
};

module.exports.updatePaymentTermStatus = {
  params: paymentTermIdParam,
  body: Joi.object().keys({
    isActive: Joi.boolean().required(),
  }),
};

module.exports.getPaymentTerms = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(50),
    q: Joi.string().trim().allow(''),
    search: Joi.string().trim().allow(''),
    appliesTo: Joi.string().valid(...Object.values(APPLIES_TO)),
    isActive: Joi.boolean(),
    sortBy: Joi.string().valid('createdAt', 'updatedAt', 'name', 'days', 'appliesTo').default('createdAt'),
    sortOrder: Joi.string().valid('asc', 'desc').default('asc'),
  }),
};

module.exports.getPaymentTermOptions = {
  query: Joi.object().keys({
    appliesTo: Joi.string().valid(...Object.values(APPLIES_TO)),
    context: Joi.string().valid(...Object.values(OPTION_CONTEXT)),
  }),
};

module.exports.getPaymentTermDetail = {
  params: paymentTermIdParam,
};

module.exports.deletePaymentTerm = {
  params: paymentTermIdParam,
};
