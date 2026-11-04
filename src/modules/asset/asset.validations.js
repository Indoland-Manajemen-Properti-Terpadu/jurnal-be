const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { ASSET_STATUS } = require('./asset.model');

const money = Joi.number().min(0);

const scheduleRow = Joi.object().keys({
  year: Joi.number().integer().min(1).required(),
  beginning: Joi.number().required(),
  expense: Joi.number().required(),
  accumulated: Joi.number().required(),
  ending: Joi.number().required(),
});

const assetSnapshot = Joi.object().keys({
  externalId: Joi.string().trim().max(100).required(),
  code: Joi.string().trim().max(100).required(),
  name: Joi.string().trim().max(255).required(),
  categoryCode: Joi.string().trim().max(100).allow('', null),
  categoryName: Joi.string().trim().max(255).allow('', null),
  acquisitionDate: Joi.date().iso().required(),
  acquisitionCost: money.required(),
  residualValue: money.default(0),
  usefulLifeYears: Joi.number().integer().min(0).max(50).default(0),
  depreciationMethod: Joi.string().valid('straight_line', 'double_declining', 'none').default('straight_line'),
  accumulatedDepreciation: money.default(0),
  netBookValue: Joi.number().required(),
  status: Joi.string()
    .valid(...ASSET_STATUS)
    .default('active'),
  monthlyEstimate: money.default(0),
  schedule: Joi.array().items(scheduleRow).max(50).default([]),
  disposalDate: Joi.date().iso().allow(null),
  disposalPrice: money.allow(null),
  disposalGainLoss: Joi.number().allow(null),
  notes: Joi.string().trim().allow('', null),
});

module.exports.syncAssets = {
  body: Joi.object().keys({
    // full = proapps sent every asset of the site, so assets missing from the list were deleted there
    full: Joi.boolean().default(false),
    assets: Joi.array().items(assetSnapshot).max(1000).required(),
  }),
};

module.exports.getAssets = {
  query: Joi.object().keys({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
    search: Joi.string().trim().allow(''),
    category: Joi.string().trim().allow(''),
    status: Joi.string().valid(...ASSET_STATUS),
    sortBy: Joi.string().valid('code', 'name', 'acquisitionDate', 'acquisitionCost', 'netBookValue', 'createdAt').default('createdAt'),
    sortOrder: Joi.string().valid('asc', 'desc').default('desc'),
  }),
};

module.exports.getAsset = {
  params: Joi.object().keys({
    assetId: Joi.string().custom(objectId).required(),
  }),
};
