const Joi = require('joi').extend(require('@joi/date'));
const { objectId } = require('../../validations/custom.validation');

const SORT_OPTIONS = ['transactionDate', 'transactionNumber', 'createdAt'].flatMap((f) => [f, `${f}:asc`, `${f}:desc`]);

module.exports.getJournalDetail = {
  params: Joi.object().keys({
    id: Joi.string().required().custom(objectId),
  }),
};

module.exports.getJournals = {
  query: Joi.object().keys({
    sortBy: Joi.string().valid(...SORT_OPTIONS),
    limit: Joi.number().integer().min(1).max(100),
    page: Joi.number().integer().min(1),
    startDate: Joi.date().format('YYYY-MM-DD'),
    endDate: Joi.date()
      .format('YYYY-MM-DD')
      .when('startDate', { is: Joi.exist(), then: Joi.date().min(Joi.ref('startDate')) }),
    status: Joi.alternatives().try(
      Joi.string().valid('ACTIVE', 'VOID', 'REVERSAL'),
      Joi.array().items(Joi.string().valid('ACTIVE', 'VOID', 'REVERSAL'))
    ),
    transactionType: Joi.string().valid('DEFAULT', 'OPENING_BALANCE', 'EXPENSE', 'CLOSING'),
    source: Joi.string().valid('manual', 'system'),
    account: Joi.alternatives().try(Joi.string().custom(objectId), Joi.array().items(Joi.string().custom(objectId))),
    tags: Joi.alternatives().try(Joi.string().custom(objectId), Joi.array().items(Joi.string().custom(objectId))),
    search: Joi.string().trim().max(100),
  }),
};

module.exports.getJournalByAccount = {
  query: Joi.object().keys({
    sortBy: Joi.string(),
    limit: Joi.number().integer(),
    page: Joi.number().integer(),
    transactionDate: Joi.date().format('YYYY-MM-DD'),
    query: Joi.string(),
  }),
  params: Joi.object().keys({
    account: Joi.string().required().custom(objectId),
  }),
};

module.exports.getJournalByAccountReconcile = {
  query: Joi.object().keys({
    sortBy: Joi.string(),
    limit: Joi.number().integer(),
    page: Joi.number().integer(),
    startDate: Joi.date().format('YYYY-MM-DD'),
    endDate: Joi.date().format('YYYY-MM-DD'),
    query: Joi.string(),
    expenditure: Joi.boolean(),
  }),
  params: Joi.object().keys({
    account: Joi.string().required().custom(objectId),
  }),
};

module.exports.createJournal = {
  body: Joi.object().keys({
    transactionNumber: Joi.number(),
    transactionDate: Joi.date().format('YYYY-MM-DD').required(),
    transactionDetail: Joi.array()
      .items(
        Joi.object().keys({
          account: Joi.required().custom(objectId),
          description: Joi.string().allow('', null),
          debit: Joi.alternatives().conditional('credit', {
            is: Joi.exist(),
            then: Joi.number(),
            otherwise: Joi.number().required().messages({ 'any.required': 'Transaksi tidak boleh kosong' }),
          }),
          credit: Joi.alternatives().conditional('debit', {
            is: Joi.exist(),
            then: Joi.number(),
            otherwise: Joi.number().required().messages({ 'any.required': 'Transaksi tidak boleh kosong' }),
          }),
        })
      )
      .required()
      .min(2),
    notes: Joi.string(),
    externalId: Joi.string().trim().max(100),
    tags: Joi.array().items(Joi.string().custom(objectId)).unique().default([]),
  }),
};

module.exports.importJournal = {
  datas: Joi.array().required().min(2),
};
