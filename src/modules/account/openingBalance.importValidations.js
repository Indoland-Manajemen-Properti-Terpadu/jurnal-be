const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { preview, commit, validateUpload } = require('../productImport/productImport.validations');

const template = {
  body: Joi.object().keys({
    balances: Joi.array()
      .items(
        Joi.object().keys({
          account: Joi.string().custom(objectId).required(),
          debit: Joi.number().min(0).default(0),
          credit: Joi.number().min(0).default(0),
        })
      )
      .max(5000)
      .required(),
  }),
};
module.exports = { template, preview, apply: commit, validateUpload };
