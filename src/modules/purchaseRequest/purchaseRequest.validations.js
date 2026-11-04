const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { PR_STATUS, PROCUREMENT_MODE } = require('./purchaseRequest.constant');

const idParam = { params: Joi.object().keys({ requestId: Joi.string().custom(objectId).required() }) };

const requestItem = Joi.object().keys({
  product: Joi.string().custom(objectId).allow('', null),
  description: Joi.string().trim().allow('', null),
  quantity: Joi.number().min(0.01).required(),
  unit: Joi.string().custom(objectId).allow('', null),
  estimatedPrice: Joi.number().min(0).default(0),
});

const requestFields = {
  transactionDate: Joi.date().required(),
  requiredDate: Joi.date().allow(null),
  department: Joi.string().trim().allow('', null),
  purpose: Joi.string().trim().allow('', null),
  procurementMode: Joi.string()
    .valid(...Object.values(PROCUREMENT_MODE))
    .required(),
  items: Joi.array().items(requestItem).min(1).required(),
  memo: Joi.string().trim().allow('', null),
};

module.exports.createPurchaseRequest = {
  body: Joi.object().keys(requestFields),
};

module.exports.updatePurchaseRequest = {
  ...idParam,
  body: Joi.object()
    .keys({ ...requestFields, transactionDate: Joi.date(), procurementMode: requestFields.procurementMode.optional() })
    .min(1),
};

module.exports.getPurchaseRequests = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().trim().allow(''),
    status: Joi.string().valid(...Object.values(PR_STATUS)),
    procurementMode: Joi.string().valid(...Object.values(PROCUREMENT_MODE)),
    startDate: Joi.date(),
    endDate: Joi.date(),
    sortBy: Joi.string().valid('transactionDate', 'createdAt', 'transactionNumber'),
    sortOrder: Joi.string().valid('asc', 'desc'),
  }),
};

module.exports.getPurchaseRequest = idParam;

module.exports.submitPurchaseRequest = idParam;

module.exports.approvePurchaseRequest = {
  ...idParam,
  body: Joi.object().keys({ note: Joi.string().trim().allow('', null) }),
};

module.exports.rejectPurchaseRequest = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).required() }),
};

module.exports.setQuotations = {
  ...idParam,
  body: Joi.object().keys({
    quotations: Joi.array()
      .items(
        Joi.object().keys({
          vendor: Joi.string().custom(objectId).required(),
          quotationNumber: Joi.string().trim().allow('', null),
          quotationDate: Joi.date().allow(null),
          validUntil: Joi.date().allow(null),
          items: Joi.array()
            .items(
              Joi.object().keys({
                requestItem: Joi.string().custom(objectId).required(),
                quantity: Joi.number().min(0.01).required(),
                unitPrice: Joi.number().min(0).required(),
              })
            )
            .min(1)
            .required(),
          notes: Joi.string().trim().allow('', null),
        })
      )
      .min(1)
      .required(),
  }),
};

module.exports.selectQuotation = {
  ...idParam,
  body: Joi.object().keys({ quotationId: Joi.string().custom(objectId).required() }),
};

module.exports.cancelPurchaseRequest = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).required() }),
};

module.exports.uploadAttachments = idParam;
