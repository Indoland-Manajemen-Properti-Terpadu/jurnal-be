const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { CASH_POCKET, DENOMINATIONS, FUND_STATUS, POCKET_TYPE } = require('./pettyCash.constant');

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
  taxInclusive: Joi.boolean(),
  tagIds: Joi.array().items(id()),
});

// staff may leave the expense account empty; the custodian or Finance sets it before verification
const settlementLine = expenseLine.keys({ expenseAccountId: id().allow(null, '') });

const fundSettings = {
  warningThresholdPct: Joi.number().integer().min(1).max(100),
  voucherApprovalThreshold: Joi.number().min(0).allow(null),
  voucherDailyRecipientLimit: money().allow(null),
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

// pocket codes: letters, digits, - and _ (stored upper case)
const pocketCode = () =>
  Joi.string()
    .trim()
    .uppercase()
    .pattern(/^[A-Z0-9_-]{2,20}$/, 'kode kantong');
const pocketDetails = {
  name: Joi.string().trim().max(100),
  provider: Joi.string().trim().max(100).allow('', null),
  accountNumber: Joi.string().trim().max(50).allow('', null),
  accountHolder: Joi.string().trim().max(100).allow('', null),
};
const nonCashPocket = Joi.object().keys({
  code: pocketCode().invalid(CASH_POCKET).required(),
  type: Joi.string().valid(POCKET_TYPE.BANK, POCKET_TYPE.EWALLET).required(),
  ...pocketDetails,
  name: pocketDetails.name.required(),
});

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
    // non-cash pockets besides cash (petty cash bank account, e-wallet, prepaid card)
    pockets: Joi.array().items(nonCashPocket).unique('code'),
    // how the pagu is split over the pockets; default all in cash
    fundingAllocation: Joi.array()
      .items(Joi.object().keys({ pocket: pocketCode().required(), amount: money().required() }))
      .unique('pocket'),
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
    // pocket that receives an increase or gives a decrease (default cash)
    pocket: pocketCode(),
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
  query: Joi.object().keys({ ...listQuery, pocket: pocketCode(), from: date(), to: date() }),
};

module.exports.addPocket = {
  params: Joi.object().keys({ fundId: id().required() }),
  body: nonCashPocket,
};

module.exports.updatePocket = {
  params: Joi.object().keys({ fundId: id().required(), pocketCode: pocketCode().required() }),
  body: Joi.object()
    .keys({ ...pocketDetails, isActive: Joi.boolean(), reason: Joi.string().trim().max(255) })
    .min(1),
};

module.exports.transferPocket = {
  params: Joi.object().keys({ fundId: id().required() }),
  body: Joi.object().keys({
    fromPocket: pocketCode().required(),
    toPocket: pocketCode().required(),
    amount: money().required(),
    date: date(),
    memo: Joi.string().trim().max(255).allow(''),
  }),
};

module.exports.recordPocketEvent = {
  params: Joi.object().keys({ fundId: id().required() }),
  body: Joi.object().keys({
    pocket: pocketCode().invalid(CASH_POCKET).required(),
    type: Joi.string().valid('ADMIN_FEE', 'INTEREST', 'INTEREST_SWEEP').required(),
    accountId: id().required(),
    amount: money().required(),
    date: date().required(),
    reference: Joi.string().trim().max(100).required(),
    memo: Joi.string().trim().max(255).allow(''),
  }),
};

// ----------------------------------------------------------------- vouchers

const voucherBody = {
  date: date().required(),
  // pocket the money was paid from (default cash)
  pocket: pocketCode(),
  beneficiary: Joi.string().trim().max(150).required(),
  description: Joi.string().trim().allow(''),
  receiptNumber: Joi.string().trim().max(100).allow('', null),
  taxInvoiceNumber: Joi.string().trim().max(50).allow('', null),
  vendorTaxId: Joi.string().trim().max(30).allow('', null),
  pphDeclaration: Joi.string().valid('NOT_REQUIRED', 'REQUIRED').allow(null),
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

module.exports.voucherPphReview = {
  params: Joi.object().keys({ voucherId: id().required() }),
  body: Joi.object().keys({ pphReviewed: Joi.boolean().valid(true).required() }),
};

module.exports.correctVoucher = {
  params: Joi.object().keys({ voucherId: id().required() }),
  body: Joi.object().keys({
    date: date().required(),
    reason: Joi.string().trim().max(255).required(),
    taxInvoiceNumber: Joi.string().trim().max(50).allow('', null),
    lines: Joi.array().items(expenseLine).min(1).required(),
  }),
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
    // balance read from the bank / e-wallet / card of every active non-cash pocket
    nonCashBalances: Joi.array()
      .items(Joi.object().keys({ pocket: pocketCode().required(), balance: Joi.number().precision(2).min(0).required() }))
      .unique('pocket'),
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
  voucherIds: Joi.array().items(id()).required(),
  bankAccountId: id().required(),
  countId: id().allow(null),
};

module.exports.previewReimbursement = {
  body: Joi.object().keys({ ...reimbursementBody, disbursementDate: date() }),
};

module.exports.createReimbursement = {
  // pocket: where the money will land (default cash)
  body: Joi.object().keys({ ...reimbursementBody, pocket: pocketCode(), notes: Joi.string().trim().allow('') }),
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
  body: Joi.object().keys({
    disbursementDate: date().required(),
    bankAccountId: id(),
    pocket: pocketCode(),
    // amount shown to the person confirming (from the disbursement preview)
    expectedTotalAmount: Joi.number().precision(2).min(0),
  }),
};

module.exports.previewDisbursement = {
  params: Joi.object().keys({ reimbursementId: id().required() }),
  query: Joi.object().keys({ bankAccountId: id(), pocket: pocketCode(), disbursementDate: date() }),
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

module.exports.disburseAdvance = {
  params: Joi.object().keys({ advanceId: id().required() }),
  // pocket the cash or transfer comes from (default cash)
  body: Joi.object().keys({ pocket: pocketCode() }),
};

module.exports.custodianVerify = {
  params: Joi.object().keys({ advanceId: id().required() }),
  // pocket that receives the leftover or pays the extra (default: that of the disbursement)
  body: Joi.object().keys({ note: Joi.string().trim().max(255), pocket: pocketCode() }),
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
    pphDeclaration: Joi.string().valid('NOT_REQUIRED', 'REQUIRED').required(),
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
    // pocket refilled by the bank (default: that of the disbursement)
    pocket: pocketCode(),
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
