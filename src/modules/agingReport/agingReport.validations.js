const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { reportBounds } = require('./agingReport.calc');
const { AGING_BUCKETS } = require('../purchaseBill/purchaseBill.aging');
const { query: tagQuery } = require('../../utils/reportTags');

const asOf = Joi.string().custom((value, helpers) => {
  try {
    reportBounds(value);
    return value;
  } catch (error) {
    return helpers.message(error.message);
  }
});
const position = { ...tagQuery, asOf };
const groupBy = (...values) =>
  Joi.string()
    .valid(...values)
    .default('party');
const search = Joi.string().trim().max(200).allow('').default('');
const narrow = { search, bucket: Joi.string().valid(...AGING_BUCKETS.map(({ key }) => key)) };
const fields = (unit) => ({
  ...position,
  groupBy: groupBy('party', 'invoice', ...(unit ? ['unit'] : [])),
  search,
  partyId: Joi.string().custom(objectId),
  // summary: what the page shows at once; the reconciliation journals and warnings are read later with full
  detail: Joi.string().valid('summary', 'full').default('full'),
});
const views = (unit) => ({
  report: { query: Joi.object().keys(fields(unit)) },
  overview: { query: Joi.object().keys(position) },
  rows: {
    query: Joi.object().keys({
      ...position,
      ...narrow,
      groupBy: groupBy('party', 'invoice', ...(unit ? ['unit'] : [])),
      page: Joi.number().integer().min(1).default(1),
      limit: Joi.number().integer().min(1).max(100).default(50),
    }),
  },
  invoices: {
    query: Joi.object().keys({
      ...position,
      ...narrow,
      groupBy: groupBy('party', ...(unit ? ['unit'] : [])),
      // the id of a row: a contact, or `unassigned` for customers without a unit
      groupId: Joi.alternatives().try(Joi.string().valid('unassigned'), Joi.string().custom(objectId)).required(),
    }),
  },
  startExport: {
    body: Joi.object().keys({ ...position, format: Joi.string().valid('pdf', 'xlsx', 'csv').required() }),
  },
  exportJob: { params: Joi.object().keys({ exportId: Joi.string().custom(objectId).required() }) },
});
module.exports = { receivable: views(true), payable: views(false) };
