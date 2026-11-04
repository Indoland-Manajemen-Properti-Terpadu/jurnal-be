const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { AMOUNT_TYPE } = require('../purchase/purchase.calc');
const { BILL_STATUS, CREDIT_SOURCE } = require('./purchaseBill.constant');

const idParam = { params: Joi.object().keys({ billId: Joi.string().custom(objectId).required() }) };
const amountType = Joi.string().valid(...Object.values(AMOUNT_TYPE));

const billItem = Joi.object().keys({
  purchaseOrderItem: Joi.string().custom(objectId).required(),
  quantity: Joi.number().min(0.01).required(),
  // default: the PO price and tax
  unitPrice: Joi.number().min(0),
  tax: Joi.string().custom(objectId).allow('', null),
  // default: the flag of the PO item
  isTaxCreditable: Joi.boolean(),
});

const headerFields = {
  transactionDate: Joi.date(),
  vendorInvoiceNumber: Joi.string().trim().allow('', null),
  // total on the vendor's invoice (with tax); a difference from the worked out total has to be confirmed
  vendorInvoiceTotal: Joi.number().min(0).allow(null),
  paymentTerm: Joi.string().custom(objectId).allow('', null),
  dueDate: Joi.date(),
  isPriceIncludeTax: Joi.boolean(),
  // default: the discount and withholding of the PO (a nominal amount is shared by the billed part)
  discountType: amountType.allow(null),
  discountValue: Joi.number().min(0),
  withholdingType: amountType.allow(null),
  withholdingValue: Joi.number().min(0),
  // default: the account and code of the PO
  withholdingAccount: Joi.string().custom(objectId).allow('', null),
  withholdingTaxCode: Joi.string().trim().allow('', null),
  tags: Joi.array().items(Joi.string().custom(objectId)),
  memo: Joi.string().trim().allow('', null),
};

/** A bill is made from a PO; without `items` it bills everything received and not yet billed. */
module.exports.createPurchaseBill = {
  body: Joi.object().keys({
    ...headerFields,
    purchaseOrder: Joi.string().custom(objectId).required(),
    transactionDate: Joi.date().required(),
    items: Joi.array().items(billItem).min(1),
  }),
};

module.exports.updatePurchaseBill = {
  ...idParam,
  body: Joi.object()
    .keys({ ...headerFields, items: Joi.array().items(billItem).min(1) })
    .min(1),
};

module.exports.getPurchaseBills = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().trim().allow(''),
    status: Joi.string().valid(...Object.values(BILL_STATUS)),
    vendor: Joi.string().custom(objectId),
    purchaseOrder: Joi.string().custom(objectId),
    overdue: Joi.boolean(),
    startDate: Joi.date(),
    endDate: Joi.date(),
    sortBy: Joi.string().valid('transactionDate', 'dueDate', 'createdAt', 'transactionNumber', 'finalAmount'),
    sortOrder: Joi.string().valid('asc', 'desc'),
  }),
};

module.exports.getPurchaseBill = idParam;
module.exports.uploadAttachments = idParam;

module.exports.verifyPurchaseBill = {
  ...idParam,
  body: Joi.object().keys({
    // AP confirms that the bill differs from the PO (price) and verifies it anyway
    acknowledgeVariance: Joi.boolean().default(false),
  }),
};

module.exports.voidPurchaseBill = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).required() }),
};

module.exports.getPayablesBySupplier = {
  query: Joi.object().keys({
    asOf: Joi.date(),
    vendor: Joi.string().custom(objectId),
  }),
};

module.exports.getVendorCredits = {
  query: Joi.object().keys({ vendor: Joi.string().custom(objectId).required() }),
};

module.exports.applyCredit = {
  ...idParam,
  body: Joi.object().keys({
    source: Joi.string()
      .valid(...Object.values(CREDIT_SOURCE))
      .required(),
    // the advance voucher or the purchase return the credit comes from
    sourceId: Joi.string().custom(objectId).required(),
    amount: Joi.number().min(0.01).required(),
    transactionDate: Joi.date().required(),
  }),
};

module.exports.unapplyCredit = {
  params: Joi.object().keys({
    billId: Joi.string().custom(objectId).required(),
    applicationId: Joi.string().custom(objectId).required(),
  }),
};
