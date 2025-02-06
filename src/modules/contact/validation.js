const Joi = require('joi').extend(require('@joi/date'));
const { objectId } = require('../../validations/custom.validation');

module.exports.validateCreateContact = {
  body: Joi.object().keys({
    displayName: Joi.string().required(),
    contactType: Joi.array().items(Joi.custom(objectId)).required(),
    title: Joi.string().valid('mr', 'ms', 'mrs').required(),
    fullName: Joi.string().required(),
    identityType: Joi.string().required().custom(objectId),
    identityNumber: Joi.string().required(),
    emails: Joi.array().items(Joi.string().email()),
    companyName: Joi.string(),
    billingAddress: Joi.object().keys({
      fullAddress: Joi.string().required(),
      rt: Joi.string(),
      rw: Joi.string(),
      number: Joi.string(),
      subdistrict: Joi.string(),
      district: Joi.string(),
      city: Joi.string(),
      province: Joi.string(),
      postalCode: Joi.string(),
    }),
    isSameBillingShipping: Joi.boolean().default(false),
    shippingAddress: Joi.object().keys({
      fullAddress: Joi.string().when('isSameBillingShipping', {
        is: true,
        then: Joi.string().optional(),
        otherwise: Joi.string().required(),
      }),
      rt: Joi.string(),
      rw: Joi.string(),
      number: Joi.string(),
      subdistrict: Joi.string(),
      district: Joi.string(),
      city: Joi.string(),
      province: Joi.string(),
      postalCode: Joi.string(),
    }),
    phone: Joi.string(),
    telephone: Joi.string(),
    fax: Joi.string(),
    npwpNumber: Joi.string(),
    banks: Joi.array().items(
      Joi.object().keys({
        bank: Joi.string().required().custom(objectId),
        branch: Joi.string().required(),
        accountName: Joi.string().required(),
        accountNumber: Joi.string().required(),
      })
    ),
    accountPayable: Joi.string().required().custom(objectId),
    accountReceivable: Joi.string().required().custom(objectId),
    paymentTerms: Joi.string().required().custom(objectId),
  }),
};

module.exports.validateGetContact = {};
