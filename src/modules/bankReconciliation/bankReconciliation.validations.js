const Joi = require('joi').extend(require('@joi/date'));
const { objectId } = require('../../validations/custom.validation');

// Bentuk baris impor saja; aturan isinya (dd/mm/yyyy, angka >= 0, Description wajib) ada di bankStatementImport.rules.
const importCell = Joi.alternatives().try(Joi.number(), Joi.string().allow('')).allow(null);
const importRow = Joi.object().keys({
  TransactionDate: Joi.string().allow('', null),
  Received: importCell,
  Spent: importCell,
  Description: Joi.string().allow('', null),
});

module.exports.importBankStatements = {
  body: Joi.object().keys({
    accountId: Joi.string().required().custom(objectId),
    // Isi tiap baris divalidasi di service (bankStatementImport.rules) supaya error per baris tampil di preview.
    entries: Joi.alternatives().try(Joi.array().items(importRow), Joi.string()),
  }),
  file: Joi.any(),
};

module.exports.confirmImportBankStatements = {
  body: Joi.object().keys({
    accountId: Joi.string().required().custom(objectId),
    // Isi tiap baris divalidasi di service dengan aturan yang sama dengan preview; error per baris ada di `data.errors`.
    statements: Joi.array().items(importRow).required().min(1),
  }),
};

module.exports.getBankStatements = {
  query: Joi.object().keys({
    accountId: Joi.string().custom(objectId),
    isReconciled: Joi.boolean(),
    startDate: Joi.date().format('YYYY-MM-DD'),
    endDate: Joi.date().format('YYYY-MM-DD'),
    minAmount: Joi.number(),
    maxAmount: Joi.number(),
    direction: Joi.string().valid('inflow', 'outflow'),
    search: Joi.string().allow('', null),
    sortBy: Joi.string(),
    limit: Joi.number().integer(),
    page: Joi.number().integer(),
  }),
};

module.exports.getReconciliationData = {
  params: Joi.object().keys({
    accountId: Joi.string().required().custom(objectId),
  }),
  query: Joi.object().keys({
    recommendationLimit: Joi.number().integer().min(1).max(20),
    maxDayDiff: Joi.number().integer().min(0).default(0),
  }),
};

module.exports.getUnreconciledJournalDetails = {
  params: Joi.object().keys({
    accountId: Joi.string().required().custom(objectId),
  }),
  query: Joi.object().keys({
    limit: Joi.number().integer(),
    page: Joi.number().integer(),
    search: Joi.string().allow('', null),
    startDate: Joi.date().format('YYYY-MM-DD'),
    endDate: Joi.date().format('YYYY-MM-DD'),
    direction: Joi.string().valid('inflow', 'outflow'),
    sortBy: Joi.string(),
  }),
};

module.exports.getUnreconciledJournalDetailsByBankStatement = {
  params: Joi.object().keys({
    bankStatementId: Joi.string().required().custom(objectId),
  }),
  query: Joi.object().keys({
    limit: Joi.number().integer(),
    page: Joi.number().integer(),
    search: Joi.string().allow('', null),
  }),
};

module.exports.matchReconciliation = {
  body: Joi.object().keys({
    bankStatementId: Joi.string().required().custom(objectId),
    journalDetailId: Joi.string().required().custom(objectId),
  }),
};

module.exports.matchReconciliationOneToMany = {
  body: Joi.object().keys({
    bankStatementId: Joi.string().required().custom(objectId),
    journalDetailIds: Joi.array().items(Joi.string().required().custom(objectId)).required().min(1),
    notes: Joi.string().allow('', null),
  }),
};

module.exports.matchReconciliationMultipleOneToMany = {
  body: Joi.object().keys({
    matches: Joi.array()
      .items(
        Joi.object().keys({
          bankStatementId: Joi.string().required().custom(objectId),
          journalDetailIds: Joi.array().items(Joi.string().required().custom(objectId)).required().min(1),
          notes: Joi.string().allow('', null),
        })
      )
      .required()
      .min(1),
  }),
};

module.exports.createReconciliationAdjustment = {
  body: Joi.object().keys({
    bankStatementId: Joi.string().required().custom(objectId),
    adjustmentAccountId: Joi.string().required().custom(objectId),
    notes: Joi.string().allow('', null),
    description: Joi.string().allow('', null),
  }),
};

module.exports.getMappingCashList = {
  params: Joi.object().keys({
    accountId: Joi.string().required().custom(objectId),
  }),
  query: Joi.object().keys({
    startDate: Joi.date().format('YYYY-MM-DD'),
    endDate: Joi.date().format('YYYY-MM-DD'),
    minAmount: Joi.number(),
    maxAmount: Joi.number(),
    direction: Joi.string().valid('inflow', 'outflow'),
    search: Joi.string().allow('', null),
    sortBy: Joi.string(),
    limit: Joi.number().integer(),
    page: Joi.number().integer(),
  }),
};

module.exports.getMappingCashDetail = {
  params: Joi.object().keys({
    bankStatementId: Joi.string().required().custom(objectId),
  }),
};

module.exports.createMappingCash = {
  body: Joi.object().keys({
    bankStatementId: Joi.string().required().custom(objectId),
    accountId: Joi.string().required().custom(objectId),
    taxId: Joi.string().custom(objectId).allow(null, ''),
    notes: Joi.string().allow('', null),
    description: Joi.string().allow('', null),
  }),
};

module.exports.deleteBankStatement = {
  params: Joi.object().keys({
    bankStatementId: Joi.string().required().custom(objectId),
  }),
};

module.exports.cancelReconciliation = {
  params: Joi.object().keys({
    matchId: Joi.string().required().custom(objectId),
  }),
};

module.exports.getReconciliationMatches = {
  query: Joi.object()
    .keys({
      journalId: Joi.string().custom(objectId),
      journalDetailId: Joi.string().custom(objectId),
      bankStatementId: Joi.string().custom(objectId),
    })
    .or('journalId', 'journalDetailId', 'bankStatementId'),
};
