const Joi = require('joi');
const periodQuery = require('../purchase/purchase.period.validation');
const { objectId } = require('../../validations/custom.validation');
const { AMOUNT_TYPE } = require('../purchase/purchase.calc');
const { BILL_STATUS, BILL_SOURCE, BILL_DISPLAY_STATUS, CREDIT_SOURCE, ATTACHMENT_KIND } = require('./purchaseBill.constant');
const { EXPENSE_PPH } = require('./purchaseBill.expense');

const idParam = { params: Joi.object().keys({ billId: Joi.string().custom(objectId).required() }) };
const amountType = Joi.string().valid(...Object.values(AMOUNT_TYPE));

const id = Joi.string().custom(objectId);

/**
 * A line is a receipt line (`goodsReceipt` + `goodsReceiptItem`), an order line (`purchaseOrder` +
 * `purchaseOrderItem`) or a typed line (`product` or `account`, with description, quantity and price). Quantity,
 * price and tax default to what is open on the receipt or order line.
 */
const billItem = Joi.object()
  .keys({
    goodsReceipt: id,
    goodsReceiptItem: id,
    purchaseOrder: id,
    purchaseOrderItem: id,
    product: id.allow(null),
    account: id.allow(null),
    description: Joi.string().trim().max(500).allow(''),
    unit: id.allow(null),
    quantity: Joi.number().min(0.01),
    unitPrice: Joi.number().min(0),
    tax: id.allow('', null),
  })
  .and('goodsReceipt', 'goodsReceiptItem')
  .and('purchaseOrder', 'purchaseOrderItem');

const headerFields = {
  transactionDate: Joi.date(),
  vendorInvoiceNumber: Joi.string().trim().allow('', null),
  taxInvoiceNumber: Joi.string().trim().max(100).allow('', null),
  // total on the vendor's invoice (with tax); a difference from the worked out total has to be confirmed
  vendorInvoiceTotal: Joi.number().min(0).allow(null),
  paymentTerm: Joi.string().custom(objectId).allow('', null),
  dueDate: Joi.date(),
  isPriceIncludeTax: Joi.boolean(),
  // default: the share of the orders' discount; no withholding
  discountType: amountType.allow(null),
  discountValue: Joi.number().min(0),
  // freight (ongkir) of the vendor's invoice; default: the share of the orders' freight
  freightSeparate: Joi.boolean(),
  shipping: Joi.array().items(Joi.object({ poId: id.required(), amount: Joi.number().min(0).required() })),
  freightAmount: Joi.number().min(0),
  withholdingType: amountType.allow(null),
  withholdingValue: Joi.number().min(0),
  // default: the `purchase_withholding_payable` mapping
  withholdingAccount: Joi.string().custom(objectId).allow('', null),
  withholdingTaxCode: Joi.string().trim().allow('', null),
  tags: Joi.array().items(Joi.string().custom(objectId)),
  memo: Joi.string().trim().allow('', null),
};

/**
 * A bill from receipts (`goodsReceipts` bills every open line of them), from orders without receipts
 * (`purchaseOrders`), or without order (`MANUAL`, typed `items` and `vendor`). `post` verifies it at once.
 */
const newBillFields = {
  ...headerFields,
  idempotencyKey: Joi.string().guid(),
  source: Joi.string()
    .valid(...Object.values(BILL_SOURCE))
    .required(),
  transactionDate: Joi.date().required(),
  vendor: id,
  goodsReceipts: Joi.array().items(id),
  purchaseOrders: Joi.array().items(id),
  items: Joi.array().items(billItem),
};

module.exports.createPurchaseBill = {
  body: Joi.object()
    .keys({ ...newBillFields, post: Joi.boolean(), acknowledgeVariance: Joi.boolean() })
    .or('goodsReceipts', 'purchaseOrders', 'items'),
};

/** The same body as `createPurchaseBill`: the numbers the bill would get, nothing is saved. */
module.exports.previewPurchaseBill = {
  body: Joi.object().keys(newBillFields).or('goodsReceipts', 'purchaseOrders', 'items'),
};

module.exports.getBillableSources = {
  query: Joi.object().keys({
    source: Joi.string().valid(BILL_SOURCE.RECEIPT, BILL_SOURCE.ORDER).required(),
    vendor: id,
    // ORDER only: the order of the "Catat faktur DP" button, listed first with the orders it may be billed with
    purchaseOrder: id,
  }),
};

module.exports.updatePurchaseBill = {
  ...idParam,
  body: Joi.object()
    .keys({ ...headerFields, items: Joi.array().items(billItem).min(1) })
    .min(1),
};

module.exports.updatePurchaseBillTags = {
  ...idParam,
  body: Joi.object().keys({ tags: Joi.array().items(id).required() }),
};

module.exports.getPurchaseBills = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().trim().allow(''),
    status: Joi.alternatives().try(
      Joi.string().valid(...Object.values(BILL_STATUS)),
      Joi.array().items(Joi.string().valid(...Object.values(BILL_STATUS)))
    ),
    displayStatus: Joi.string().valid(...Object.values(BILL_DISPLAY_STATUS)),
    type: Joi.string().valid('faktur', 'biaya', 'all'),
    source: Joi.string().valid(...Object.values(BILL_SOURCE)),
    vendor: id,
    tag: Joi.alternatives().try(id, Joi.array().items(id).min(1)),
    purchaseOrder: id,
    goodsReceipt: id,
    overdue: Joi.boolean(),
    payable: Joi.boolean(),
    ...periodQuery,
    bookedThisMonth: Joi.boolean(),
    sortBy: Joi.string().valid('transactionDate', 'dueDate', 'createdAt', 'transactionNumber', 'finalAmount'),
    sortOrder: Joi.string().valid('asc', 'desc'),
  }),
};

module.exports.getPurchaseBill = idParam;
// multipart form: `attachments` (files) and `kind`; without kind the files are other attachments
module.exports.uploadAttachments = {
  ...idParam,
  body: Joi.object().keys({
    kind: Joi.string()
      .valid(...Object.values(ATTACHMENT_KIND))
      .default(ATTACHMENT_KIND.OTHER),
  }),
};

module.exports.verifyPurchaseBill = {
  ...idParam,
  body: Joi.object().keys({
    // AP confirms that the bill differs from the order (price) and verifies it anyway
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
    // the paid down payment request or the purchase return the credit comes from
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

module.exports.previewRetentionRelease = {
  body: Joi.object().keys({ purchaseOrder: id.required() }),
};

module.exports.createRetentionRelease = {
  body: Joi.object().keys({
    purchaseOrder: id.required(),
    bastNumber: Joi.string().trim().min(1).max(100).required(),
    bastDate: Joi.date(),
    releaseDate: Joi.date(),
    memo: Joi.string().trim().allow('', null),
    tags: Joi.array().items(id),
  }),
};

const expenseLine = Joi.object().keys({
  category: Joi.string().trim().min(1).max(100).required(),
  description: Joi.string().trim().max(500).required(),
  gross: Joi.number().greater(0).required(),
  account: id.required(),
  ppn: Joi.boolean(),
  ppnTax: id.allow('', null),
  pphTax: id.allow('', null),
  taxes: Joi.array().items(id).max(2).unique(),
});

const expenseDraftFields = {
  vendor: id.required(),
  department: id.allow(null),
  transactionDate: Joi.date().required(),
  vendorInvoiceNumber: Joi.string().trim().max(100).allow('', null),
  payLater: Joi.boolean().required(),
  dueDate: Joi.date().allow(null),
  paidDirect: Joi.object()
    .keys({
      date: Joi.date().required(),
      source: Joi.string().trim().max(100).allow('', null),
      account: id.required(),
    })
    .allow(null),
  lines: Joi.array().items(expenseLine).min(1).required(),
  pphType: Joi.string()
    .valid(...Object.keys(EXPENSE_PPH))
    .default('none'),
  taxInvoiceNumber: Joi.string().trim().max(100).allow('', null),
  memo: Joi.string().trim().max(2000).allow('', null),
  tags: Joi.array().items(id).max(20).default([]),
};

const expenseParam = { params: Joi.object().keys({ expenseId: id.required() }) };

module.exports.getExpenses = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().trim().allow(''),
    status: Joi.alternatives().try(
      Joi.string().valid(
        'draft',
        'pending_verification',
        'pending_approval',
        'returned',
        'rejected',
        'cancelled',
        'overdue',
        'unpaid',
        'paid'
      ),
      Joi.array().items(
        Joi.string().valid(
          'draft',
          'pending_verification',
          'pending_approval',
          'returned',
          'rejected',
          'cancelled',
          'overdue',
          'unpaid',
          'paid'
        )
      )
    ),
    category: Joi.string().trim().max(100),
    tag: id,
    department: id,
    ...periodQuery,
    sortBy: Joi.string().valid('transactionDate', 'createdAt', 'transactionNumber', 'total', 'dueDate'),
    sortOrder: Joi.string().valid('asc', 'desc'),
  }),
};

module.exports.getExpenseTags = {
  query: Joi.object().keys({
    limit: Joi.number().integer().min(1).max(100).default(100),
    search: Joi.string().trim().max(100).allow(''),
  }),
};

module.exports.createExpenseTag = {
  body: Joi.object().keys({
    name: Joi.string().trim().min(1).max(100).required(),
  }),
};

module.exports.createExpenseDraft = { body: Joi.object().keys(expenseDraftFields) };
module.exports.getExpense = expenseParam;
module.exports.updateExpenseDraft = {
  ...expenseParam,
  body: Joi.object().keys(expenseDraftFields),
};
module.exports.submitExpense = expenseParam;
module.exports.previewExpenseDraft = {
  body: Joi.object().keys({
    lines: Joi.array()
      .items(
        Joi.object().keys({
          gross: Joi.number().min(0).required(),
          ppn: Joi.boolean(),
          ppnTax: id.allow('', null),
          pphTax: id.allow('', null),
          taxes: Joi.array().items(id).max(2).unique(),
        })
      )
      .min(1)
      .required(),
    pphType: Joi.string()
      .valid(...Object.keys(EXPENSE_PPH))
      .default('none'),
  }),
};
module.exports.verifyExpense = {
  ...expenseParam,
  body: Joi.object().keys({
    lines: Joi.array()
      .items(
        Joi.object().keys({
          index: Joi.number().integer().min(0).required(),
          account: id.required(),
          ppn: Joi.boolean().required(),
        })
      )
      .min(1),
    pphType: Joi.string()
      .valid(...Object.keys(EXPENSE_PPH))
      .optional(),
    taxInvoiceNumber: Joi.string().trim().max(100).allow('', null),
    note: Joi.string().trim().max(1000).allow('', null),
  }),
};
module.exports.previewExpenseVerification = {
  ...expenseParam,
  body: Joi.object().keys({
    lines: Joi.array()
      .items(Joi.object().keys({ index: Joi.number().integer().min(0).required(), ppn: Joi.boolean().required() }))
      .min(1)
      .required(),
    pphType: Joi.string()
      .valid(...Object.keys(EXPENSE_PPH))
      .required(),
  }),
};
module.exports.returnExpense = {
  ...expenseParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).max(1000).required() }),
};
module.exports.approveExpense = {
  ...expenseParam,
  body: Joi.object().keys({ note: Joi.string().trim().max(1000).allow('', null) }),
};
module.exports.rejectExpense = {
  ...expenseParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).max(1000).required() }),
};
module.exports.cancelExpense = {
  ...expenseParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).max(1000).required() }),
};
module.exports.uploadExpenseAttachments = expenseParam;

/** Export accepts exactly the list filters; pagination is ignored by the export service. */
module.exports.exportList = {
  query: module.exports.getPurchaseBills.query.keys({ format: Joi.string().valid('xlsx', 'csv', 'pdf').default('xlsx') }),
};

module.exports.exportDocument = {
  ...module.exports.getPurchaseBill,
  query: Joi.object({ format: Joi.string().valid('xlsx', 'csv', 'pdf').default('xlsx') }),
};

module.exports.exportExpenseList = {
  query: module.exports.getExpenses.query.keys({ format: Joi.string().valid('xlsx', 'csv', 'pdf').default('xlsx') }),
};
module.exports.exportExpenseDocument = {
  ...expenseParam,
  query: Joi.object({ format: Joi.string().valid('xlsx', 'csv', 'pdf').default('xlsx') }),
};

module.exports.getRetentionTasks = { query: Joi.object().keys(periodQuery) };
