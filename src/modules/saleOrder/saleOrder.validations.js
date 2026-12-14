const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { DISCOUNT_TYPE } = require('../sale/sale.constant');
const { ORDER_STATUS } = require('./saleOrder.constant');

const idParam = { params: Joi.object().keys({ orderId: Joi.string().custom(objectId).required() }) };
const discountType = Joi.string().valid(DISCOUNT_TYPE.PERCENTAGE, DISCOUNT_TYPE.NOMINAL);

const orderItem = Joi.object().keys({
  product: Joi.string().custom(objectId).allow('', null),
  description: Joi.string().trim().allow('', null),
  quantity: Joi.number().min(0.01).required(),
  unitPrice: Joi.number().min(0).required(),
  tax: Joi.string().custom(objectId).allow('', null),
  taxes: Joi.array().items(Joi.string().custom(objectId)).unique(),
});

const fields = {
  customer: Joi.string().custom(objectId),
  transactionDate: Joi.date(),
  targetDate: Joi.date().allow(null),
  paymentTerm: Joi.string().custom(objectId).allow('', null),
  tags: Joi.array().items(Joi.string().custom(objectId)),
  unitTower: Joi.string().trim().allow('', null),
  customerRefNumber: Joi.string().trim().allow('', null),
  deliveryAddress: Joi.string().trim().allow('', null),
  isPriceIncludeTax: Joi.boolean(),
  discountType: discountType.allow(null),
  discountValue: Joi.number()
    .min(0)
    .when('discountType', { is: DISCOUNT_TYPE.PERCENTAGE, then: Joi.number().max(100) }),
  terms: Joi.string().trim().allow('', null),
  message: Joi.string().trim().allow('', null).max(2000),
  memo: Joi.string().trim().allow('', null),
};

/** The target date may not be before the order date; checked here when the body carries both dates. */
const targetNotBeforeDate = (value, helpers) => {
  if (value.transactionDate && value.targetDate && new Date(value.targetDate) < new Date(value.transactionDate)) {
    return helpers.message('Target selesai tidak boleh sebelum tanggal pesanan');
  }
  return value;
};

module.exports.createSaleOrder = {
  body: Joi.object()
    .keys({
      ...fields,
      customer: fields.customer.required(),
      transactionDate: fields.transactionDate.required(),
      // empty: numbered automatically (Settings > Penomoran Dokumen)
      transactionNumber: Joi.string().trim().allow('', null),
      items: Joi.array().items(orderItem).min(1).required(),
    })
    .custom(targetNotBeforeDate),
};

module.exports.createFromQuote = {
  params: Joi.object().keys({ quoteId: Joi.string().custom(objectId).required() }),
  body: Joi.object().keys({ targetDate: Joi.date().allow(null) }),
};

module.exports.updateSaleOrder = {
  ...idParam,
  body: Joi.object()
    .keys({ ...fields, items: Joi.array().items(orderItem).min(1) })
    .min(1)
    .custom(targetNotBeforeDate),
};

module.exports.getSaleOrders = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().trim().allow(''),
    // several statuses: ?status=CONFIRMED&status=PARTIALLY_INVOICED (the invoice form's "Ambil dari Pesanan")
    status: Joi.array()
      .items(Joi.string().valid(...Object.values(ORDER_STATUS)))
      .single(),
    tab: Joi.string().valid('running', 'finished', 'cancelled'),
    actionable: Joi.boolean(),
    customer: Joi.string().custom(objectId),
    startDate: Joi.date(),
    endDate: Joi.date(),
    sortBy: Joi.string().valid('transactionDate', 'createdAt', 'transactionNumber', 'targetDate', 'total'),
    sortOrder: Joi.string().valid('asc', 'desc'),
  }),
};

module.exports.getSaleOrder = idParam;
// Recipients and a note for the customer. Without `emails` an order is marked as sent without an email (send), or
// the saved / customer addresses are used (resend).
const sendBody = {
  body: Joi.object().keys({
    emails: Joi.array().items(Joi.string().trim().email()).max(10),
    message: Joi.string().trim().allow('').max(2000),
  }),
};

module.exports.sendSaleOrder = { ...idParam, ...sendBody };
module.exports.resendSaleOrder = { ...idParam, ...sendBody };
module.exports.confirmSaleOrder = idParam;
module.exports.duplicateSaleOrder = idParam;
module.exports.deleteSaleOrder = idParam;
module.exports.cancelSaleOrder = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).required() }),
};
