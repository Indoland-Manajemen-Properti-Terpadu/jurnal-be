const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { PURCHASE_NUMBER_TYPES, SALE_NUMBER_TYPES } = require('../purchase/purchase.constant');

// Number Format
module.exports.createNumberFormat = {
  body: Joi.object().keys({
    type: Joi.string()
      .valid('invoice', 'transaction', ...PURCHASE_NUMBER_TYPES, ...SALE_NUMBER_TYPES)
      .required(),
    prefix: Joi.string().trim().allow('').default(''),
    suffix: Joi.string().trim().allow('').default(''),
    status: Joi.string().valid('active', 'inactive').default('active'),
    startNumber: Joi.number().integer().min(1).default(1),
  }),
};

module.exports.updateNumberFormat = {
  params: Joi.object().keys({
    numberFormatId: Joi.string().custom(objectId).required(),
  }),
  body: Joi.object().keys({
    prefix: Joi.string().trim().allow(''),
    suffix: Joi.string().trim().allow(''),
    status: Joi.string().valid('active', 'inactive'),
    startNumber: Joi.number().integer().min(1),
  }),
};

module.exports.getNumberFormats = {
  query: Joi.object().keys({
    type: Joi.string().valid('invoice', 'transaction', ...PURCHASE_NUMBER_TYPES, ...SALE_NUMBER_TYPES),
  }),
};

module.exports.getNumberFormatDetail = {
  params: Joi.object().keys({
    numberFormatId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.deleteNumberFormat = {
  params: Joi.object().keys({
    numberFormatId: Joi.string().custom(objectId).required(),
  }),
};

// Account Mapping
module.exports.updateAccountMapping = {
  params: Joi.object().keys({
    mappingId: Joi.string().custom(objectId).required(),
  }),
  body: Joi.object().keys({
    account: Joi.string().custom(objectId).allow(null, ''),
  }),
};

module.exports.batchUpdateAccountMappings = {
  body: Joi.object().keys({
    mappings: Joi.array()
      .items(
        Joi.object().keys({
          id: Joi.string().custom(objectId).required(),
          account: Joi.string().custom(objectId).allow(null, ''),
        })
      )
      .min(1)
      .required(),
  }),
};

// General Setting
module.exports.updateGeneralSetting = {
  body: Joi.object().keys({
    decimalPrecision: Joi.number().integer().min(0).max(4),
    negativeNumberFormat: Joi.string().valid('parentheses', 'minus'),
    // removed: petty cash approval levels now come from Settings > Alur Persetujuan. Accepted and ignored so a
    // frontend that still sends it keeps working; remove once the frontend no longer does
    isPropertyManagement: Joi.any().strip(),
    purchaseHighValueLimit: Joi.number().min(0),
    purchaseSegregationOfDuties: Joi.boolean(),
    stockDeductOnSale: Joi.boolean(),
    purchaseFreightPolicy: Joi.string().valid('capitalize', 'expense'),
    // moved to Settings > Profil Perusahaan (/settings/company-profile): accepted and ignored so a client that still
    // sends them keeps working
    companyAddress: Joi.any().strip(),
    companyNpwp: Joi.any().strip(),
    companyPhone: Joi.any().strip(),
  }),
};

// Pending Change Setting
const pendingChangeValidation = require('../pendingChange/pendingChange.validations');

module.exports.updatePendingChangeSetting = pendingChangeValidation.updatePendingChangeSetting;

module.exports.ensureTax = {
  body: Joi.object().keys({
    rate: Joi.number().min(0).max(100).required(),
    name: Joi.string().trim(),
  }),
};
