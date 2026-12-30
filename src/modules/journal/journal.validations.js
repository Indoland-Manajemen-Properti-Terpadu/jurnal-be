const Joi = require('joi').extend(require('@joi/date'));
const { objectId } = require('../../validations/custom.validation');
const {
  getLineError,
  hasDistinctAccounts,
  isTransactionDateAllowed,
  MAX_AMOUNT,
  REFERENCE_NUMBER_MAX_LENGTH,
  MESSAGES: JOURNAL_RULE_MESSAGES,
} = require('./journal.rules');
const { TRANSACTION_TYPES, MANUAL_TRANSACTION_TYPES } = require('./journal.constant');
const { MODULE_KEYS } = require('./journal.source');
const { PERIOD, maxOneYear: reportMaxOneYear } = require('../../utils/reportFilter');
const { query: reportTagQuery } = require('../../utils/reportTags');

const SORT_OPTIONS = ['transactionDate', 'transactionNumber', 'createdAt'].flatMap((f) => [f, `${f}:asc`, `${f}:desc`]);

module.exports.getJournalDetail = {
  params: Joi.object().keys({
    id: Joi.string().required().custom(objectId),
  }),
};

module.exports.exportJournalDetail = module.exports.getJournalDetail;

module.exports.exportAccountTransactions = {
  params: Joi.object().keys({ account: Joi.string().required().custom(objectId) }),
  query: Joi.object().keys({
    startDate: Joi.date().format('YYYY-MM-DD').required(),
    endDate: Joi.date().format('YYYY-MM-DD').min(Joi.ref('startDate')).required(),
    search: Joi.string().trim().max(100).allow(''),
    query: Joi.string().trim().max(100).allow(''),
  }),
};

const moduleKeys = Joi.alternatives().try(
  Joi.string().valid(...MODULE_KEYS),
  Joi.array().items(Joi.string().valid(...MODULE_KEYS))
);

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
    transactionType: Joi.string().valid(...TRANSACTION_TYPES),
    source: Joi.string().valid('manual', 'system'),
    // module that posted the journal (Penjualan, Pembelian, Gudang, ...), one or several
    module: moduleKeys,
    account: Joi.alternatives().try(Joi.string().custom(objectId), Joi.array().items(Joi.string().custom(objectId))),
    tags: Joi.alternatives().try(Joi.string().custom(objectId), Joi.array().items(Joi.string().custom(objectId))),
    search: Joi.string().trim().max(100),
  }),
};

const maxOneYear = (value, helpers) => {
  const start = new Date(value.startDate);
  const end = new Date(value.endDate);
  const oneYearLater = new Date(start);
  oneYearLater.setFullYear(start.getFullYear() + 1);
  if (end > oneYearLater) {
    return helpers.message('Rentang waktu maksimal adalah 1 tahun');
  }
  return value;
};

// Same filters as getJournals (without paging); the period is required and limited to one year
module.exports.exportJournals = {
  query: Joi.object()
    .keys({
      // one key or several joined by commas, like the list default ('transactionDate:desc,transactionNumber:desc')
      sortBy: Joi.string().custom((value, helpers) =>
        value.split(',').every((key) => SORT_OPTIONS.includes(key.trim())) ? value : helpers.error('any.invalid')
      ),
      startDate: Joi.date().format('YYYY-MM-DD').required(),
      endDate: Joi.date().format('YYYY-MM-DD').min(Joi.ref('startDate')).required(),
      status: Joi.alternatives().try(
        Joi.string().valid('ACTIVE', 'VOID', 'REVERSAL'),
        Joi.array().items(Joi.string().valid('ACTIVE', 'VOID', 'REVERSAL'))
      ),
      transactionType: Joi.string().valid(...TRANSACTION_TYPES),
      source: Joi.string().valid('manual', 'system'),
      module: moduleKeys,
      account: Joi.alternatives().try(Joi.string().custom(objectId), Joi.array().items(Joi.string().custom(objectId))),
      tags: Joi.alternatives().try(Joi.string().custom(objectId), Joi.array().items(Joi.string().custom(objectId))),
      search: Joi.string().trim().max(100),
    })
    .custom(maxOneYear),
};
module.exports.maxOneYear = maxOneYear;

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

// over-limit amounts (including ones too large for a JS number) get the same Indonesian message
const amount = () =>
  Joi.number()
    .min(0)
    .max(MAX_AMOUNT)
    .messages({ 'number.max': JOURNAL_RULE_MESSAGES.maxAmount, 'number.unsafe': JOURNAL_RULE_MESSAGES.maxAmount });

const lineRule = (value, helpers) => {
  const error = getLineError(value);
  return error ? helpers.message(error) : value;
};

const distinctAccountsRule = (value, helpers) =>
  hasDistinctAccounts(value) ? value : helpers.message(JOURNAL_RULE_MESSAGES.sameAccount);

const transactionDateRule = (value, helpers) =>
  isTransactionDateAllowed(value) ? value : helpers.message(JOURNAL_RULE_MESSAGES.futureDate);

module.exports.createJournal = {
  body: Joi.object().keys({
    transactionNumber: Joi.number(),
    // custom transaction number typed by the user (letters allowed, e.g. "QA-JRNL-001"), unique per site
    referenceNumber: Joi.string().trim().max(REFERENCE_NUMBER_MAX_LENGTH).allow('', null),
    transactionDate: Joi.date().format('YYYY-MM-DD').required().custom(transactionDateRule),
    // Transfer Uang / Terima Uang / Kirim Uang; omitted = DEFAULT
    transactionType: Joi.string().valid(...MANUAL_TRANSACTION_TYPES),
    transactionDetail: Joi.array()
      .items(
        Joi.object()
          .keys({
            account: Joi.required().custom(objectId),
            equityMovement: Joi.string().valid('capital_contribution', 'owner_distribution'),
            isRestricted: Joi.boolean().strict(),
            description: Joi.string().allow('', null),
            debit: Joi.alternatives().conditional('credit', {
              is: Joi.exist(),
              then: amount(),
              otherwise: amount().required().messages({ 'any.required': 'Transaksi tidak boleh kosong' }),
            }),
            credit: Joi.alternatives().conditional('debit', {
              is: Joi.exist(),
              then: amount(),
              otherwise: amount().required().messages({ 'any.required': 'Transaksi tidak boleh kosong' }),
            }),
          })
          .custom(lineRule)
      )
      .required()
      .min(2)
      .custom(distinctAccountsRule),
    notes: Joi.string(),
    externalId: Joi.string().trim().max(100),
    tags: Joi.array().items(Joi.string().custom(objectId)).unique().default([]),
  }),
};

module.exports.importJournalFile = {
  file: Joi.object()
    .keys({
      path: Joi.string().required(),
      originalname: Joi.string().required(),
    })
    .unknown(true)
    .required()
    .messages({ 'any.required': 'Pilih file Excel atau CSV untuk diimport.' }),
};

// General journal report (Laporan > Jurnal Umum): the period is a preset (default this month) or custom dates
const generalJournalQuery = {
  ...reportTagQuery,
  period: Joi.string()
    .valid(...Object.values(PERIOD))
    .default(PERIOD.THIS_MONTH),
  // dates are only used (and then required) for the custom period
  startDate: Joi.date().format('YYYY-MM-DD').when('period', { is: PERIOD.CUSTOM, then: Joi.required() }),
  endDate: Joi.date()
    .format('YYYY-MM-DD')
    .when('period', { is: PERIOD.CUSTOM, then: Joi.date().min(Joi.ref('startDate')).required() }),
  // number of the journal (also `#17050`), document number, account (number or name) or description of a line
  search: Joi.string().trim().max(100),
  module: moduleKeys,
  status: Joi.alternatives().try(
    Joi.string().valid('ACTIVE', 'VOID', 'REVERSAL'),
    Joi.array().items(Joi.string().valid('ACTIVE', 'VOID', 'REVERSAL'))
  ),
  account: Joi.alternatives().try(Joi.string().custom(objectId), Joi.array().items(Joi.string().custom(objectId))),
  // chronological by default
  order: Joi.string().valid('asc', 'desc').default('asc'),
};

module.exports.getGeneralJournal = {
  query: Joi.object()
    .keys({
      ...generalJournalQuery,
      page: Joi.number().integer().min(1).default(1),
      limit: Joi.number().integer().min(1).max(200).default(50),
    })
    .custom(reportMaxOneYear),
};

// the exports always contain every journal of the filters
module.exports.exportGeneralJournal = {
  query: Joi.object().keys(generalJournalQuery).custom(reportMaxOneYear),
};
