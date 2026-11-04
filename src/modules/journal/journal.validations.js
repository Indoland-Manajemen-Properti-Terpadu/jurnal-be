const Joi = require('joi').extend(require('@joi/date'));
const { objectId } = require('../../validations/custom.validation');

module.exports.getJournalDetail = {
  params: Joi.object().keys({
    id: Joi.string().required().custom(objectId),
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
