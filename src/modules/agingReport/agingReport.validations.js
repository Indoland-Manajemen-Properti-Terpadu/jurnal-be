const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { reportBounds } = require('./agingReport.calc');
const { query: tagQuery } = require('../../utils/reportTags');

const asOf = Joi.string().custom((value, helpers) => {
  try {
    reportBounds(value);
    return value;
  } catch (error) {
    return helpers.message(error.message);
  }
});
const fields = (unit) => ({
  ...tagQuery,
  asOf,
  groupBy: Joi.string()
    .valid(...(unit ? ['party', 'invoice', 'unit'] : ['party', 'invoice']))
    .default('party'),
  search: Joi.string().trim().max(200).allow('').default(''),
  partyId: Joi.string().custom(objectId),
  // summary: what the page shows at once; the reconciliation journals and warnings are read later with full
  detail: Joi.string().valid('summary', 'full').default('full'),
});
module.exports = {
  receivable: { query: Joi.object().keys(fields(true)) },
  payable: { query: Joi.object().keys(fields(false)) },
};
