const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { SALE_ADJUSTMENT_TYPE } = require('./sale.constant');

// display statuses plus the filter-only codes PARTIAL_PAID (Dibayar Sebagian) and RETURNED (Diretur)
const DISPLAY_STATUSES = ['DRAFT', 'UNPAID', 'PAID', 'OVERDUE', 'VOID', 'PARTIAL_PAID', 'RETURNED'];

// One display status or several ("UNPAID,PAID,OVERDUE" or repeated query params)
const paymentStatusSchema = Joi.alternatives().try(
  Joi.string()
    .trim()
    .custom((value, helpers) => {
      const codes = value.split(',').map((code) => code.trim());
      return codes.every((code) => DISPLAY_STATUSES.includes(code)) ? value : helpers.error('any.invalid');
    }),
  Joi.array().items(Joi.string().valid(...DISPLAY_STATUSES))
);

const { MAX_CUSTOMERS } = require('./sale.recurring');

const saleItemSchema = Joi.object().keys({
  product: Joi.string().custom(objectId).required(),
  description: Joi.string().trim().allow('', null),
  quantity: Joi.number().min(0.01).required(),
  unitPrice: Joi.number().min(0).required(),
  tax: Joi.string().custom(objectId).allow('', null),
  taxes: Joi.array().items(Joi.string().custom(objectId)).unique(),
  // the order line this invoice line bills (invoice made from a sale order); quantities are checked against what is left
  saleOrderItem: Joi.string().custom(objectId).allow('', null),
});

module.exports.createSale = {
  body: Joi.object()
    .keys({
      externalId: Joi.string().trim().allow('', null),
      lateFeeRecognitionMode: Joi.string().valid('ACCRUAL', 'ON_PAYMENT').when('$isApiToken', {
        is: true,
        otherwise: Joi.forbidden(),
      }),
      // the confirmed sale order this invoice is made from (it becomes "Selesai")
      saleOrder: Joi.string().custom(objectId).allow('', null),
      customer: Joi.string().required(),
      emails: Joi.array().items(Joi.string().email()).default([]),
      billingAddress: Joi.string().trim().allow('', null),
      transactionDate: Joi.date().required(),
      transactionNumber: Joi.string().trim().allow('', null),
      tags: Joi.array().items(Joi.string().custom(objectId)).default([]),
      customerRefNumber: Joi.string().trim().allow('', null),
      paymentTerm: Joi.string().custom(objectId).allow('', null),
      dueDate: Joi.date()
        .required()
        .when('$isApiToken', {
          is: true,
          otherwise: Joi.date().min(Joi.ref('transactionDate')),
        }),
      isPriceIncludeTax: Joi.boolean().default(false),
      items: Joi.array().items(saleItemSchema).min(1).required(),
      discountType: Joi.string().valid('percentage', 'nominal').allow(null),
      discountValue: Joi.number()
        .min(0)
        .default(0)
        .when('discountType', { is: 'percentage', then: Joi.number().max(100) }),
      withholdingType: Joi.string().valid('percentage', 'nominal').allow(null),
      withholdingValue: Joi.number()
        .min(0)
        .default(0)
        .when('withholdingType', { is: 'percentage', then: Joi.number().max(100) }),
      withholdingAccount: Joi.string().custom(objectId).allow('', null),
      message: Joi.string().trim().allow('', null),
      memo: Joi.string().trim().allow('', null),
      // DRAFT: saved without journals and without being sent; SENT: issued (journals posted)
      status: Joi.string().valid('DRAFT', 'SENT').default('SENT'),
      // "Save & Send": also email the invoice to the customer (only for status SENT)
      sendEmail: Joi.boolean().default(false),
    })
    .custom((value, helpers) => {
      if (value.status === 'DRAFT' && value.sendEmail) return helpers.message('Draft tidak dapat dikirim ke email customer');
      return value;
    }),
};

module.exports.updateSale = {
  params: Joi.object().keys({
    saleId: Joi.string().required(),
  }),
  body: Joi.object().keys({
    externalId: Joi.string().trim().allow('', null),
    customer: Joi.string(),
    emails: Joi.array().items(Joi.string().email()),
    billingAddress: Joi.string().trim().allow('', null),
    transactionDate: Joi.date(),
    transactionNumber: Joi.string().trim().allow('', null),
    tags: Joi.array().items(Joi.string().custom(objectId)),
    customerRefNumber: Joi.string().trim().allow('', null),
    paymentTerm: Joi.string().custom(objectId).allow('', null),
    dueDate: Joi.date(),
    isPriceIncludeTax: Joi.boolean(),
    items: Joi.array().items(saleItemSchema).min(1),
    discountType: Joi.string().valid('percentage', 'nominal').allow(null),
    discountValue: Joi.number()
      .min(0)
      .when('discountType', { is: 'percentage', then: Joi.number().max(100) }),
    withholdingType: Joi.string().valid('percentage', 'nominal').allow(null),
    withholdingValue: Joi.number()
      .min(0)
      .when('withholdingType', { is: 'percentage', then: Joi.number().max(100) }),
    withholdingAccount: Joi.string().custom(objectId).allow('', null),
    message: Joi.string().trim().allow('', null),
    memo: Joi.string().trim().allow('', null),
    status: Joi.string().valid('DRAFT', 'SENT', 'VOID'),
  }),
};

module.exports.getSales = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
    search: Joi.string().trim().allow(''),
    externalId: Joi.string().trim().allow(''),
    sortBy: Joi.string().trim().default('transactionDate'),
    sortOrder: Joi.string().valid('asc', 'desc').default('desc'),
    status: Joi.string().valid('DRAFT', 'SENT', 'PARTIAL_PAID', 'PAID', 'OVERDUE', 'VOID'),
    paymentStatus: paymentStatusSchema,
    excludeDraft: Joi.boolean(),
    customer: Joi.string().custom(objectId),
    // alias of `customer`
    customerId: Joi.string().custom(objectId),
    tags: Joi.string().allow(''),
    startDate: Joi.date(),
    endDate: Joi.date(),
  }),
};

module.exports.getSaleDetail = {
  params: Joi.object().keys({ saleId: Joi.string().required() }),
};

module.exports.deleteSale = {
  params: Joi.object().keys({ saleId: Joi.string().required() }),
};

module.exports.printSalePdf = {
  params: Joi.object().keys({ saleId: Joi.string().required() }),
};

module.exports.generateInvoiceLink = {
  params: Joi.object().keys({ saleId: Joi.string().required() }),
};

module.exports.getPublicInvoice = {
  params: Joi.object().keys({ linkToken: Joi.string().required() }),
};

module.exports.voidSale = {
  params: Joi.object().keys({ saleId: Joi.string().required() }),
};

module.exports.getSaleByTransactionNumber = {
  params: Joi.object().keys({ transactionNumber: Joi.string().required() }),
};

module.exports.syncLateFee = {
  params: Joi.object().keys({ externalId: Joi.string().required() }),
  body: Joi.object().keys({
    amount: Joi.number().required(),
  }),
};

module.exports.syncSaleAdjustment = {
  params: Joi.object().keys({ externalId: Joi.string().required() }),
  body: Joi.object().keys({
    idempotencyKey: Joi.string().trim().max(200),
    type: Joi.string().valid(SALE_ADJUSTMENT_TYPE.INCREASE, SALE_ADJUSTMENT_TYPE.DECREASE).required(),
    amount: Joi.number().positive().required(),
    reason: Joi.string().trim().allow('', null),
    items: Joi.when('type', {
      is: SALE_ADJUSTMENT_TYPE.DECREASE,
      then: Joi.array()
        .items(
          Joi.object().keys({
            productExternalCode: Joi.string().required(),
            amount: Joi.number().positive().required(),
          })
        )
        .min(1)
        .required(),
      otherwise: Joi.array()
        .items(
          Joi.object().keys({
            productExternalCode: Joi.string().required(),
            amount: Joi.number().positive().required(),
          })
        )
        .optional(),
    }),
  }),
};

module.exports.syncSaleAddItem = {
  params: Joi.object().keys({
    externalId: Joi.string().required(),
  }),
  body: Joi.object()
    .keys({
      product: Joi.string().allow('', null),
      productExternalCode: Joi.string().trim().allow('', null),
      description: Joi.string().trim().allow('', null),
      quantity: Joi.number().min(0.0001).default(1),
      unitPrice: Joi.number().min(0).required(),
      tax: Joi.string().custom(objectId).allow('', null),
      idempotencyKey: Joi.string().allow('', null),
    })
    .or('product', 'productExternalCode'),
};

module.exports.syncSaleRemoveItem = {
  params: Joi.object().keys({
    externalId: Joi.string().required(),
    productIdentifier: Joi.string().required(),
  }),
  query: Joi.object().keys({
    reason: Joi.string().trim().allow('', null),
    idempotencyKey: Joi.string().allow('', null),
  }),
  body: Joi.object().keys({
    reason: Joi.string().trim().allow('', null),
    idempotencyKey: Joi.string().allow('', null),
  }),
};

module.exports.syncSaleRemoveItemPost = {
  params: Joi.object().keys({
    externalId: Joi.string().required(),
  }),
  body: Joi.object()
    .keys({
      productIdentifier: Joi.string().allow('', null),
      productExternalCode: Joi.string().trim().allow('', null),
      product: Joi.string().allow('', null),
      itemId: Joi.string().allow('', null),
      reason: Joi.string().trim().allow('', null),
      idempotencyKey: Joi.string().allow('', null),
    })
    .or('productIdentifier', 'productExternalCode', 'product', 'itemId'),
};

module.exports.getReceivablesByCustomer = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
    search: Joi.string().trim().allow(''),
  }),
};

module.exports.getReceivablesAging = {
  query: Joi.object().keys({
    asOf: Joi.date(),
    customer: Joi.string().custom(objectId),
  }),
};

module.exports.getReceivableInvoices = {
  query: Joi.object().keys({
    asOf: Joi.date(),
    customer: Joi.string().custom(objectId).required(),
  }),
};

module.exports.getSalesByCustomer = {
  params: Joi.object().keys({
    customerId: Joi.string().custom(objectId).required(),
  }),
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
    search: Joi.string().trim().allow(''),
    sortBy: Joi.string().trim().default('createdAt'),
    sortOrder: Joi.string().valid('asc', 'desc').default('desc'),
    status: Joi.string().valid('DRAFT', 'SENT', 'PARTIAL_PAID', 'PAID', 'OVERDUE', 'VOID'),
    paymentStatus: paymentStatusSchema,
    excludeDraft: Joi.boolean(),
    startDate: Joi.date(),
    endDate: Joi.date(),
    tags: Joi.string().allow(''),
  }),
};

module.exports.exportSalesByCustomer = {
  params: Joi.object().keys({
    customerId: Joi.string().custom(objectId).required(),
  }),
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
  }),
};

module.exports.sendSale = {
  params: Joi.object().keys({ saleId: Joi.string().required() }),
  body: Joi.object().keys({
    sendEmail: Joi.boolean().default(true),
    // recipients of the invoice email; replace the ones saved on the sale (else those, else the customer's emails)
    emails: Joi.array().items(Joi.string().trim().email()),
  }),
};

module.exports.sendInvoiceReminder = {
  params: Joi.object().keys({ saleId: Joi.string().custom(objectId).required() }),
  body: Joi.object().keys({
    email: Joi.string().trim().email().max(254),
    message: Joi.string().trim().min(1).max(5000),
  }),
};

module.exports.getReceivableSummary = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    startDate: Joi.date(),
    endDate: Joi.date(),
  }),
};

const RECEIVABLE_AGING_FILTERS = ['current', 'overdue', 'dueNext7', 'days1to30', 'days31to60', 'days61to90', 'over90'];
const asOfDay = Joi.string()
  .pattern(/^\d{4}-\d{2}-\d{2}$/)
  .custom((value, helpers) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : helpers.error('date.format');
  });
const receivableWorkbenchFilters = {
  asOf: asOfDay,
  search: Joi.string().trim().max(100).allow(''),
  customer: Joi.string().custom(objectId),
  aging: Joi.string().valid(...RECEIVABLE_AGING_FILTERS),
  sortOrder: Joi.string().valid('asc', 'desc'),
};

module.exports.getReceivablesWorkbench = {
  query: Joi.object().keys({ asOf: asOfDay }),
};

module.exports.getReceivablesWorkbenchCustomers = {
  query: Joi.object().keys({
    ...receivableWorkbenchFilters,
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    sortBy: Joi.string().valid('total', 'credit').default('total'),
    sortOrder: Joi.string().valid('asc', 'desc').default('desc'),
  }),
};

module.exports.getReceivablesWorkbenchInvoices = {
  query: Joi.object().keys({
    ...receivableWorkbenchFilters,
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    sortBy: Joi.string()
      .valid('dueDate', 'remainingAmount', 'transactionDate', 'finalAmount', 'paidAmount')
      .default('dueDate'),
    sortOrder: Joi.string().valid('asc', 'desc').default('asc'),
  }),
};

module.exports.getReceivablesWorkbenchCustomer = {
  params: Joi.object().keys({ customerId: Joi.string().custom(objectId).required() }),
};

module.exports.exportReceivablesWorkbench = {
  query: Joi.object().keys({
    ...receivableWorkbenchFilters,
    view: Joi.string().valid('customers', 'invoices').default('invoices'),
    sortBy: Joi.string().valid(
      'total',
      'credit',
      'dueDate',
      'remainingAmount',
      'transactionDate',
      'finalAmount',
      'paidAmount'
    ),
  }),
};

module.exports.exportReceivablesWorkbenchFile = {
  params: Joi.object().keys({ format: Joi.string().valid('pdf', 'xlsx', 'csv').required() }),
  query: module.exports.exportReceivablesWorkbench.query.keys({ sortOrder: Joi.string().valid('asc', 'desc') }),
};

module.exports.getStatusCounts = {
  query: Joi.object().keys({
    siteId: Joi.string().custom(objectId),
    search: Joi.string().trim().allow(''),
    customer: Joi.string().custom(objectId),
    // alias of `customer`
    customerId: Joi.string().custom(objectId),
    tags: Joi.string().allow(''),
    startDate: Joi.date(),
    endDate: Joi.date(),
  }),
};

module.exports.createRecurringInvoices = {
  body: Joi.object().keys({
    product: Joi.string().custom(objectId).required(),
    // shown in the line description; customers already billed for it are skipped
    period: Joi.string().trim().max(40).allow('', null),
    transactionDate: Joi.date().required(),
    dueDate: Joi.date().min(Joi.ref('transactionDate')).required(),
    unitPrice: Joi.number().min(0).required(),
    customers: Joi.array().items(Joi.string().custom(objectId)).min(1).max(MAX_CUSTOMERS).unique().required(),
  }),
};
