const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { RETURN_STATUS, SETTLEMENT } = require('./saleReturn.constant');

const idParam = { params: Joi.object().keys({ returnId: Joi.string().custom(objectId).required() }) };

const returnItem = Joi.object().keys({
  saleItem: Joi.string().custom(objectId).required(),
  quantity: Joi.number().min(0.01).required(),
});

module.exports.createSaleReturn = {
  body: Joi.object().keys({
    sale: Joi.string().custom(objectId).required(),
    transactionDate: Joi.date().required(),
    // empty: numbered automatically (Settings > Penomoran Dokumen)
    transactionNumber: Joi.string().trim().allow('', null),
    reason: Joi.string().trim().required(),
    settlement: Joi.string()
      .valid(...Object.values(SETTLEMENT))
      .default(SETTLEMENT.REDUCE_INVOICE),
    memo: Joi.string().trim().allow('', null),
    items: Joi.array().items(returnItem).min(1).required(),
  }),
};

module.exports.updateSaleReturn = {
  ...idParam,
  body: Joi.object()
    .keys({
      transactionDate: Joi.date(),
      transactionNumber: Joi.string().trim().min(1),
      reason: Joi.string().trim(),
      settlement: Joi.string().valid(...Object.values(SETTLEMENT)),
      memo: Joi.string().trim().allow('', null),
      items: Joi.array().items(returnItem).min(1),
    })
    .min(1),
};

module.exports.getSaleReturns = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().trim().allow(''),
    status: Joi.string().valid(...Object.values(RETURN_STATUS)),
    tab: Joi.string().valid('draft', 'pending', 'rejected', 'issued', 'completed', 'cancelled'),
    actionable: Joi.boolean(),
    customer: Joi.string().custom(objectId),
    sale: Joi.string().custom(objectId),
    startDate: Joi.date(),
    endDate: Joi.date(),
    period: Joi.string().valid('all'),
    sortBy: Joi.string().valid('transactionDate', 'createdAt', 'transactionNumber', 'finalAmount'),
    sortOrder: Joi.string().valid('asc', 'desc'),
  }),
};

module.exports.getSaleReturn = idParam;
module.exports.exportSaleReturn = {
  params: idParam.params.keys({ format: Joi.string().valid('xlsx', 'csv').required() }),
};
module.exports.exportSaleReturns = {
  params: Joi.object().keys({ format: Joi.string().valid('pdf', 'xlsx', 'csv').required() }),
  query: module.exports.getSaleReturns.query,
};
module.exports.postSaleReturn = idParam;
module.exports.approveSaleReturn = {
  ...idParam,
  body: Joi.object().keys({
    note: Joi.string().trim().allow('').default(''),
    approvalStage: Joi.number().integer().min(0).required(),
  }),
};
module.exports.rejectSaleReturn = { ...idParam, body: Joi.object().keys({ reason: Joi.string().trim().required() }) };

module.exports.voidSaleReturn = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).required() }),
};

module.exports.refundSaleReturn = {
  ...idParam,
  body: Joi.object().keys({
    // cash or bank account the money is paid from
    depositAccount: Joi.string().custom(objectId).required(),
    refundDate: Joi.date().required(),
    memo: Joi.string().trim().allow('', null),
  }),
};

module.exports.requestSaleReturnRefund = {
  ...idParam,
  body: Joi.object().keys({
    requestKey: Joi.string().guid({ version: 'uuidv4' }),
    depositAccount: Joi.string().custom(objectId).required(),
    paymentSchedule: Joi.date().required(),
    recipientBank: Joi.object()
      .keys({
        bankName: Joi.string().trim().required(),
        accountNumber: Joi.string().trim().required(),
        accountHolder: Joi.string().trim().required(),
      })
      .required(),
    reason: Joi.string().trim().min(1).max(2000).required(),
    amount: Joi.number().positive().required(),
  }),
};

module.exports.unrefundSaleReturn = idParam;

module.exports.deleteSaleReturn = idParam;

module.exports.applyReturnCredit = {
  ...idParam,
  body: Joi.object().keys({
    sale: Joi.string().custom(objectId).required(),
    amount: Joi.number().min(0.01).required(),
    appliedAt: Joi.date().required(),
    memo: Joi.string().trim().allow('', null).max(2000),
  }),
};

module.exports.unapplyReturnCredit = {
  params: Joi.object().keys({
    returnId: Joi.string().custom(objectId).required(),
    applicationId: Joi.string().custom(objectId).required(),
  }),
};
