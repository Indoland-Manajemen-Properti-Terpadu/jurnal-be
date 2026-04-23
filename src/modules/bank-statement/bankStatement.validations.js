const Joi = require('joi').extend(require('@joi/date'));
const { objectId } = require('../../validations/custom.validation');
const { FILE_UPLOAD_FIELD } = require('./bankStatement.constant');

const baseBankStatement = {
  params: Joi.object().keys({
    accountId: Joi.string().required().custom(objectId),
  }),
};

module.exports.getBankStatement = {
  ...baseBankStatement,
  query: Joi.object().keys({
    page: Joi.number().default(1),
    limit: Joi.number().default(10),
    query: Joi.string().empty('').default(''),
    sortBy: Joi.string().default('transactionDate'),
    sortOrder: Joi.string().valid('asc', 'desc').default('asc'),
    withTransaction: Joi.boolean().default(false),
  }),
};

module.exports.csvBankStatement = {
  datas: Joi.array().required().min(2),
};

module.exports.submitBankStatement = {
  ...baseBankStatement,
  body: Joi.object().keys({
    datas: Joi.array()
      .required()
      // .min(2)
      .items(
        Joi.object().keys({
          transactionName: Joi.string(),
          transactionDate: Joi.date().format('DD/MM/YYYY').required(),
          debit: Joi.number().default(0),
          credit: Joi.number().default(0),
        })
      ),
  }),
};

module.exports.importBankStatement = {
  params: Joi.object().keys({
    accountId: Joi.string().required().custom(objectId),
  }),
  file: Joi.object()
    .required()
    .keys({
      fieldname: Joi.string().required().valid(FILE_UPLOAD_FIELD),
      originalname: Joi.string().required(),
      encoding: Joi.string(),
      mimetype: Joi.string().required().valid('text/csv'),
      destination: Joi.string(),
      filename: Joi.string(),
      path: Joi.string().required(),
      size: Joi.number().required().max(5000000),
    }),
};

module.exports.importBankStatements = {
  body: Joi.object().keys({
    accountId: Joi.string().required().custom(objectId),
    entries: Joi.array()
      .required()
      .items(
        Joi.object().keys({
          date: Joi.date().required(),
          description: Joi.string().allow('').default(''),
          amount: Joi.number().required(),
          reference: Joi.string().allow('').default(''),
        })
      ),
  }),
};
