const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { DENOMINATIONS, FUND_STATUS } = require('./pettyCash.constant');

const id = () => Joi.string().custom(objectId);
const date = () => Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
const money = () => Joi.number().precision(2).positive();
const reasonBody = Joi.object().keys({ reason: Joi.string().trim().max(255).required() });

const listQuery = {
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
  sortBy: Joi.string(),
};

const expenseLine = Joi.object().keys({
  expenseAccountId: id().required(),
  description: Joi.string().trim().max(255).allow(''),
  amount: Joi.number().precision(2).min(0).required(),
  taxId: id().allow(null),
  tagIds: Joi.array().items(id()),
});

// staff may leave the expense account empty; the custodian or Finance sets it before verification
const settlementLine = expenseLine.keys({ expenseAccountId: id().allow(null, '') });

const fundSettings = {
  warningThresholdPct: Joi.number().integer().min(1).max(100),
  voucherApprovalThreshold: Joi.number().min(0).allow(null),
  attachmentRequiredThreshold: Joi.number().min(0).allow(null),
  requireCountBeforeReimbursement: Joi.boolean(),
  requireWitness: Joi.boolean(),
  singleUserOverride: Joi.boolean(),
  advanceMaxAmount: Joi.number().min(0).allow(null),
  advanceApprovalThreshold: Joi.number().min(0).allow(null),
  advanceSettlementDays: Joi.number().integer().min(0).max(60),
  advanceExcludeSaturday: Joi.boolean(),
  advanceExcludeSunday: Joi.boolean(),
};

const denomination = Joi.number().integer().min(0);

// ----------------------------------------------------------------- funds

module.exports.getFunds = {
  query: Joi.object().keys({
    ...listQuery,
    status: Joi.string().valid(...Object.values(FUND_STATUS)),
    search: Joi.string().trim().allow(''),
  }),
};

module.exports.fundParam = {
  params: Joi.object().keys({ fundId: id().required() }),
};

module.exports.createFund = {
  body: Joi.object().keys({
    code: Joi.string().trim().max(20).required(),
    name: Joi.string().trim().max(150).required(),
    accountId: id().required(),
    pagu: money().required(),
    custodianId: id().required(),
    fundingBankAccountId: id().allow(null),
    fundingDate: date(),
    ...fundSettings,
  }),
};

module.exports.updateFund = {
  params: Joi.object().keys({ fundId: id().required() }),
  body: Joi.object()
    .keys({
      name: Joi.string().trim().max(150),
      custodianId: id(),
      status: Joi.string().valid(FUND_STATUS.ACTIVE, FUND_STATUS.INACTIVE),
      reason: Joi.string().trim().max(255),
      ...fundSettings,
    })
    .min(1),
};

module.exports.adjustPagu = {
  params: Joi.object().keys({ fundId: id().required() }),
  body: Joi.object().keys({
    newPagu: money().required(),
    bankAccountId: id().required(),
    date: date(),
    reason: Joi.string().trim().max(255).required(),
  }),
};

module.exports.closeFund = {
  params: Joi.object().keys({ fundId: id().required() }),
  body: Joi.object().keys({
    bankAccountId: id().required(),
    date: date(),
    reason: Joi.string().trim().max(255).required(),
  }),
};

module.exports.getCashBook = {
  params: Joi.object().keys({ fundId: id().required() }),
  query: Joi.object().keys({ ...listQuery, from: date(), to: date() }),
};

// ----------------------------------------------------------------- vouchers

const voucherBody = {
  date: date().required(),
  beneficiary: Joi.string().trim().max(150).required(),
  description: Joi.string().trim().allow(''),
  receiptNumber: Joi.string().trim().max(100).allow('', null),
  taxInvoiceNumber: Joi.string().trim().max(50).allow('', null),
  vendorTaxId: Joi.string().trim().max(30).allow('', null),
  lines: Joi.array().items(expenseLine).min(1).required(),
  submit: Joi.boolean().default(false),
};

module.exports.getVouchers = {
  query: Joi.object().keys({
    ...listQuery,
    fundId: id(),
    status: Joi.string(),
    from: date(),
    to: date(),
    search: Joi.string().trim().allow(''),
  }),
};

module.exports.voucherParam = {
  params: Joi.object().keys({ voucherId: id().required() }),
};

module.exports.createVoucher = {
  body: Joi.object().keys({ fundId: id().required(), ...voucherBody }),
};

module.exports.updateVoucher = {
  params: Joi.object().keys({ voucherId: id().required() }),
  body: Joi.object().keys(voucherBody),
};

module.exports.voucherReason = {
  params: Joi.object().keys({ voucherId: id().required() }),
  body: reasonBody,
};

module.exports.voucherAttachment = {
  params: Joi.object().keys({ voucherId: id().required(), attachmentId: id().required() }),
};

module.exports.attachmentParam = {
  params: Joi.object().keys({ attachmentId: id().required() }),
};

module.exports.attachmentFile = {
  params: Joi.object().keys({ attachmentId: id().required() }),
  query: Joi.object().keys({
    expires: Joi.number().integer().required(),
    signature: Joi.string().hex().length(64).required(),
  }),
};

// ----------------------------------------------------------------- counts

module.exports.getCounts = {
  query: Joi.object().keys({ ...listQuery, fundId: id(), status: Joi.string(), from: date(), to: date() }),
};

module.exports.countParam = {
  params: Joi.object().keys({ countId: id().required() }),
};

module.exports.createCount = {
  body: Joi.object().keys({
    fundId: id().required(),
    countedAt: Joi.date().iso(),
    witnessedBy: id().allow(null),
    denominations: Joi.object()
      .keys({
        ...Object.fromEntries(DENOMINATIONS.notes.map((value) => [value, denomination])),
        coins: Joi.object().keys(Object.fromEntries(DENOMINATIONS.coins.map((value) => [value, denomination]))),
      })
      .required(),
    reason: Joi.string().trim().max(500).allow('', null),
    submit: Joi.boolean().default(false),
  }),
};

module.exports.submitCount = {
  params: Joi.object().keys({ countId: id().required() }),
  body: Joi.object().keys({ reason: Joi.string().trim().max(500) }),
};

module.exports.countReason = {
  params: Joi.object().keys({ countId: id().required() }),
  body: reasonBody,
};

// ----------------------------------------------------------------- reimbursements

const reimbursementBody = {
  fundId: id().required(),
  voucherIds: Joi.array().items(id()).min(1).required(),
  bankAccountId: id().required(),
  countId: id().allow(null),
};

module.exports.previewReimbursement = {
  body: Joi.object().keys({ ...reimbursementBody, disbursementDate: date() }),
};

module.exports.createReimbursement = {
  body: Joi.object().keys({ ...reimbursementBody, notes: Joi.string().trim().allow('') }),
};

module.exports.getReimbursements = {
  query: Joi.object().keys({ ...listQuery, fundId: id(), status: Joi.string(), from: date(), to: date() }),
};

module.exports.reimbursementParam = {
  params: Joi.object().keys({ reimbursementId: id().required() }),
};

module.exports.reimbursementReason = {
  params: Joi.object().keys({ reimbursementId: id().required() }),
  body: reasonBody,
};

module.exports.disburseReimbursement = {
  params: Joi.object().keys({ reimbursementId: id().required() }),
  body: Joi.object().keys({ disbursementDate: date().required(), bankAccountId: id() }),
};

// ----------------------------------------------------------------- cash advances

module.exports.getAdvances = {
  query: Joi.object().keys({
    ...listQuery,
    fundId: id(),
    requesterId: id(),
    status: Joi.string(),
    overdue: Joi.boolean(),
    from: date(),
    to: date(),
    search: Joi.string().trim().allow(''),
  }),
};

module.exports.advanceParam = {
  params: Joi.object().keys({ advanceId: id().required() }),
};

module.exports.createAdvance = {
  body: Joi.object().keys({
    fundId: id().required(),
    amount: money().required(),
    purpose: Joi.string().trim().max(500).required(),
  }),
};

module.exports.approveAdvance = {
  params: Joi.object().keys({ advanceId: id().required() }),
  body: Joi.object().keys({ amount: money(), note: Joi.string().trim().max(255) }),
};

module.exports.advanceNote = {
  params: Joi.object().keys({ advanceId: id().required() }),
  body: Joi.object().keys({ note: Joi.string().trim().max(255) }),
};

module.exports.advanceReason = {
  params: Joi.object().keys({ advanceId: id().required() }),
  body: reasonBody,
};

module.exports.submitSettlement = {
  params: Joi.object().keys({ advanceId: id().required() }),
  body: Joi.object().keys({
    date: date().required(),
    beneficiary: Joi.string().trim().max(150).allow(''),
    description: Joi.string().trim().allow(''),
    receiptNumber: Joi.string().trim().max(100).allow('', null),
    taxInvoiceNumber: Joi.string().trim().max(50).allow('', null),
    vendorTaxId: Joi.string().trim().max(30).allow('', null),
    lines: Joi.array().items(settlementLine).default([]),
  }),
};

module.exports.setSettlementAccounts = {
  params: Joi.object().keys({ advanceId: id().required() }),
  body: Joi.object().keys({
    lines: Joi.array()
      .items(Joi.object().keys({ lineNo: Joi.number().integer().min(1).required(), expenseAccountId: id().required() }))
      .min(1)
      .unique('lineNo')
      .required(),
  }),
};

module.exports.convertToReceivable = {
  params: Joi.object().keys({ advanceId: id().required() }),
  body: Joi.object().keys({
    bankAccountId: id().required(),
    date: date(),
    reason: Joi.string().trim().max(255).required(),
  }),
};

module.exports.userParam = {
  params: Joi.object().keys({ userId: id().required() }),
};

module.exports.userReason = {
  params: Joi.object().keys({ userId: id().required() }),
  body: reasonBody,
};

module.exports.overrideOverdue = {
  params: Joi.object().keys({ userId: id().required() }),
  body: Joi.object().keys({
    until: Joi.date().iso().greater('now').allow(null).required(),
    reason: Joi.string().trim().max(255).required(),
  }),
};

// ----------------------------------------------------------------- reports

module.exports.getPendingVouchers = {
  query: Joi.object().keys({ fundId: id(), asOf: date() }),
};

module.exports.getExpenseSummary = {
  query: Joi.object().keys({
    fundId: id(),
    from: date(),
    to: date(),
    groupBy: Joi.string().valid('account', 'tag', 'month'),
  }),
};

module.exports.getAdvanceSummary = {
  query: Joi.object().keys({ fundId: id(), requesterId: id(), from: date(), to: date() }),
};

module.exports.getPeriodEndCheck = {
  query: Joi.object().keys({ date: date().required() }),
};

module.exports.getAuditLogs = {
  query: Joi.object().keys({
    ...listQuery,
    entityType: Joi.string().valid('FUND', 'VOUCHER', 'COUNT', 'REIMBURSEMENT', 'ADVANCE', 'USER_RESTRICTION'),
    entityId: id(),
    action: Joi.string(),
  }),
};
