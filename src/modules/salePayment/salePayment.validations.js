const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

module.exports.createSalePayment = {
  body: Joi.object().keys({
    sale: Joi.string().required(),
    idempotencyKey: Joi.string().trim().max(200),
    previousPaymentKey: Joi.string().trim().max(250),
    depositAccount: Joi.string().allow('', null),
    paymentMethod: Joi.string().allow('', null),
    paymentDate: Joi.date().required(),
    dueDate: Joi.date().allow(null),
    // multipart sends a single tag as a plain string
    tags: Joi.array().items(Joi.string().custom(objectId)).single().default([]),
    transactionNumber: Joi.string().trim().allow('', null),
    memo: Joi.string().trim().allow('', null),
    amount: Joi.number().min(0.01).required(),
    lateFeeAmount: Joi.number().min(0).default(0),
    // Alokasi otomatis untuk pembayaran parsial tanpa `items` (prioritas: listrik, air, IPL SC, IPL SF, lainnya, denda).
    autoAllocate: Joi.boolean().default(false),
    items: Joi.array()
      .items(
        Joi.object()
          .keys({
            // identify the sale item by its own id (works for every product) or by the product external code
            saleItem: Joi.string().custom(objectId),
            productExternalCode: Joi.string().trim(),
            amount: Joi.number().min(0.01).required(),
          })
          .or('saleItem', 'productExternalCode')
      )
      .optional(),
  }),
};

module.exports.createSaleAllocationPayment = {
  body: Joi.object()
    .keys({
      sales: Joi.array().items(Joi.string().required()).unique().min(1),
      allocations: Joi.array()
        .min(1)
        .items(
          Joi.object().keys({
            sale: Joi.string().required(),
            previousPaymentKey: Joi.string().trim().max(250),
            amount: Joi.number().min(0.01).required(),
            lateFeeAmount: Joi.number().min(0).required(),
            items: module.exports.createSalePayment.body.extract('items').required(),
          })
        )
        .unique('sale'),
      paymentMethod: Joi.string().allow('', null),
      paymentDate: Joi.date().required(),
      memo: Joi.string().trim().allow('', null),
      amount: Joi.number().min(0.01).required(),
      idempotencyKey: Joi.string().trim().required(),
    })
    .xor('sales', 'allocations'),
};

module.exports.getPaymentsBySale = {
  params: Joi.object().keys({
    saleId: Joi.string().required(),
  }),
};

module.exports.getSalePaymentDetail = {
  params: Joi.object().keys({
    paymentId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.deleteSalePayment = {
  params: Joi.object().keys({
    paymentId: Joi.string().custom(objectId).required(),
  }),
  body: Joi.object().keys({
    reason: Joi.string().trim().min(3).max(500).required(),
  }),
};

module.exports.deletePaymentByExternalSaleId = {
  params: Joi.object().keys({
    externalId: Joi.string().required(),
  }),
};

module.exports.deletePaymentBySale = {
  params: Joi.object().keys({
    saleId: Joi.string().required(),
  }),
};

module.exports.printReceipt = {
  params: Joi.object().keys({
    paymentId: Joi.string().custom(objectId).required(),
  }),
};

module.exports.getSalePayments = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
    search: Joi.string().trim().allow(''),
    sale: Joi.string().trim().allow(''),
    customer: Joi.string().custom(objectId).allow(''),
    paymentMethod: Joi.string().trim().allow(''),
    depositAccount: Joi.string().custom(objectId).allow(''),
    hasOverpayment: Joi.boolean(),
    startDate: Joi.date(),
    endDate: Joi.date(),
    sortBy: Joi.string().trim().default('paymentDate'),
    sortOrder: Joi.string().valid('asc', 'desc').default('desc'),
  }),
};

module.exports.getSalePaymentJournal = {
  params: Joi.object().keys({
    paymentId: Joi.string().custom(objectId).required(),
  }),
};
