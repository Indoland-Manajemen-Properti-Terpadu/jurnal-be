const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { EXPENSE_STATUS, EXPENSE_PAYMENT_STATUS } = require('./expense.constant');
const { GROUP_BY } = require('./expense.report');

const id = Joi.string().custom(objectId);
const idParam = { params: Joi.object().keys({ expenseId: id.required() }) };
const paymentIdParam = { params: Joi.object().keys({ paymentId: id.required() }) };

const line = Joi.object().keys({
  expenseAccount: id.required(),
  description: Joi.string().trim().max(255).allow('').default(''),
  // before tax
  amount: Joi.number().greater(0).required(),
  tax: id.allow(null, ''),
  tags: Joi.array().items(id).default([]),
});

const deduction = Joi.object().keys({
  account: id.required(),
  description: Joi.string().trim().max(255).allow('').default(''),
  amount: Joi.number().greater(0).required(),
});

module.exports.createExpense = {
  body: Joi.object().keys({
    transactionDate: Joi.date().required(),
    // pay later: recorded to accounts payable, paid with a payment
    payLater: Joi.boolean().default(false),
    dueDate: Joi.date().allow(null),
    // who receives the money
    contact: id.required(),
    paymentMethod: id.allow(null, ''),
    // cash or bank account the money leaves; the payment method's or the default deposit account when empty
    depositAccount: id.allow(null, ''),
    referenceNumber: Joi.string().trim().max(100).allow('', null).default(''),
    lines: Joi.array().items(line).min(1).required(),
    deductions: Joi.array().items(deduction).default([]),
    tags: Joi.array().items(id).default([]),
    memo: Joi.string().trim().max(2000).allow('', null).default(''),
  }),
};

module.exports.getExpenses = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().trim().allow(''),
    status: Joi.alternatives().try(
      Joi.string().valid(...Object.values(EXPENSE_STATUS)),
      Joi.array().items(Joi.string().valid(...Object.values(EXPENSE_STATUS)))
    ),
    contact: id,
    payLater: Joi.boolean(),
    // unpaid and past the due date
    overdue: Joi.boolean(),
    startDate: Joi.date(),
    endDate: Joi.date(),
    sortBy: Joi.string().valid('transactionDate', 'createdAt', 'transactionNumber', 'totalAmount', 'dueDate'),
    sortOrder: Joi.string().valid('asc', 'desc'),
  }),
};

module.exports.getExpense = idParam;
module.exports.uploadAttachments = idParam;

module.exports.updateExpense = {
  ...idParam,
  body: Joi.object()
    .keys({
      referenceNumber: Joi.string().trim().max(100).allow(''),
      memo: Joi.string().trim().max(2000).allow(''),
      tags: Joi.array().items(id),
    })
    .min(1),
};

module.exports.payExpense = {
  ...idParam,
  body: Joi.object().keys({
    transactionDate: Joi.date().required(),
    // default: what is left to pay
    amount: Joi.number().greater(0),
    depositAccount: id.allow(null, ''),
    paymentMethod: id.allow(null, ''),
    referenceNumber: Joi.string().trim().max(100).allow('', null).default(''),
    memo: Joi.string().trim().max(2000).allow('', null).default(''),
  }),
};

module.exports.approveExpense = {
  ...idParam,
  body: Joi.object().keys({ note: Joi.string().trim().max(500).allow('', null) }),
};

module.exports.rejectExpense = {
  ...idParam,
  body: Joi.object().keys({ reason: Joi.string().trim().min(3).max(500).required() }),
};

module.exports.getExpenseReport = {
  query: Joi.object().keys({
    startDate: Joi.date(),
    endDate: Joi.date().min(Joi.ref('startDate')),
    groupBy: Joi.string().valid(...GROUP_BY),
  }),
};

const voidBody = Joi.object().keys({ reason: Joi.string().trim().min(3).max(500).required() });
module.exports.voidExpense = { ...idParam, body: voidBody };
module.exports.voidExpensePayment = { ...paymentIdParam, body: voidBody };

module.exports.getExpensePayments = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1),
    limit: Joi.number().integer().min(1).max(100),
    search: Joi.string().trim().allow(''),
    expense: id,
    status: Joi.string().valid(...Object.values(EXPENSE_PAYMENT_STATUS)),
    startDate: Joi.date(),
    endDate: Joi.date(),
    sortOrder: Joi.string().valid('asc', 'desc'),
  }),
};
