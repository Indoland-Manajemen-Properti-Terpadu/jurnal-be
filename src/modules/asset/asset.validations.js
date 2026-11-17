const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');
const { ASSET_STATUS } = require('./asset.model');
const { DEPRECIATION_METHOD } = require('./asset.constant');
const { ASSET_CONDITION, MAX_PHOTOS } = require('./asset.info');

const money = Joi.number().min(0);

// the acquisition date books the purchase journal, so it cannot be after today (Jakarta time, the app's calendar)
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const notInFuture = (value, helpers) =>
  value.toISOString().slice(0, 10) > today() ? helpers.message('Tanggal perolehan tidak boleh di masa depan') : value;

const text = (max) => Joi.string().trim().max(max).allow('', null);

// absolute http(s) link, or a path proapps serves (`/storage/...`) that is resolved against the proapps host
const photo = Joi.string()
  .trim()
  .max(500)
  .pattern(/^(https?:\/\/|\/(?!\/))\S+$/);

// descriptive data; `vendor` is free text like in proapps, so email is not format-checked
const detailFields = {
  brand: text(255),
  modelType: text(255),
  serialNumber: text(255),
  warrantyUntil: Joi.date().iso().allow(null),
  condition: Joi.string()
    .valid(...ASSET_CONDITION)
    .allow(null),
  location: text(500),
  vendor: Joi.object()
    .keys({ name: text(255), phone: text(50), email: text(255), address: text(1000) })
    .allow(null),
  // supplier contact; sets the vendor text from the contact
  vendorContactId: Joi.string().custom(objectId).allow(null),
  photos: Joi.array().items(photo).max(MAX_PHOTOS),
};

// a sync batch must not fail on one odd value from proapps: an unknown condition or empty date is read as empty
const syncDetailFields = {
  ...detailFields,
  warrantyUntil: Joi.date().iso().allow('', null),
  condition: Joi.string().trim().max(30).allow('', null),
  photos: Joi.array().items(Joi.string().trim().max(500)).max(MAX_PHOTOS),
};

// master data only; fields from older proapps payloads (depreciation, status, schedule) are stripped
const assetSnapshot = Joi.object()
  .keys({
    externalId: Joi.string().trim().max(100).required(),
    code: Joi.string().trim().max(100).required(),
    name: Joi.string().trim().max(255).required(),
    categoryCode: Joi.string().trim().max(100).allow('', null),
    categoryName: Joi.string().trim().max(255).allow('', null),
    acquisitionDate: Joi.date().iso().required(),
    acquisitionCost: money.required(),
    notes: Joi.string().trim().allow('', null),
    ...syncDetailFields,
  })
  .options({ stripUnknown: true });

module.exports.syncAssets = {
  body: Joi.object().keys({
    // full = proapps sent every asset of the site, so pending assets missing from the list were deleted there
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
    sortBy: Joi.string()
      .valid('code', 'name', 'acquisitionDate', 'acquisitionCost', 'netBookValue', 'createdAt')
      .default('createdAt'),
    sortOrder: Joi.string().valid('asc', 'desc').default('desc'),
  }),
};

module.exports.getAsset = {
  params: Joi.object().keys({
    assetId: Joi.string().custom(objectId).required(),
  }),
};

const activationFields = {
  assetAccount: Joi.string().custom(objectId).required(),
  // account credited for the purchase (cash/bank or payable)
  creditAccount: Joi.string().custom(objectId).required(),
  accumDeprAccount: Joi.string().custom(objectId).allow(null),
  deprExpenseAccount: Joi.string().custom(objectId).allow(null),
  depreciationMethod: Joi.string()
    .valid(...DEPRECIATION_METHOD)
    .required(),
  usefulLifeYears: Joi.number().integer().min(0).max(50).default(0),
  residualValue: money.default(0),
  // depreciation already booked before the asset was activated here
  accumulatedDepreciation: money.default(0),
  depreciationStartDate: Joi.date().iso().allow(null),
};

module.exports.activateAsset = {
  params: Joi.object().keys({
    assetId: Joi.string().custom(objectId).required(),
  }),
  body: Joi.object().keys(activationFields),
};

const tagIds = Joi.array().items(Joi.string().custom(objectId)).max(20);

module.exports.createAsset = {
  body: Joi.object().keys({
    code: Joi.string().trim().max(100).required(),
    name: Joi.string().trim().max(255).required(),
    categoryCode: Joi.string().trim().max(100).allow('', null),
    categoryName: Joi.string().trim().max(255).allow('', null),
    acquisitionDate: Joi.date().iso().custom(notInFuture).required(),
    acquisitionCost: money.required(),
    notes: Joi.string().trim().allow('', null),
    ...detailFields,
    tags: tagIds.default([]),
    // given: the asset is active right away; omitted: it waits as pending
    activation: Joi.object().keys(activationFields),
  }),
};

module.exports.updateAsset = {
  params: Joi.object().keys({
    assetId: Joi.string().custom(objectId).required(),
  }),
  body: Joi.object()
    .keys({
      code: Joi.string().trim().max(100),
      name: Joi.string().trim().max(255),
      categoryCode: Joi.string().trim().max(100).allow('', null),
      categoryName: Joi.string().trim().max(255).allow('', null),
      acquisitionDate: Joi.date().iso().custom(notInFuture),
      acquisitionCost: money,
      notes: Joi.string().trim().allow('', null),
      ...detailFields,
      tags: tagIds,
      // accounts and depreciation of an active asset (same fields as when activating)
      activation: Joi.object().keys(activationFields),
    })
    .min(1),
};

module.exports.runDepreciation = {
  body: Joi.object().keys({
    // book up to this month (YYYY-MM); empty means last month
    upTo: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])$/),
    // only this asset
    assetId: Joi.string().custom(objectId),
  }),
};

module.exports.deleteAsset = {
  params: Joi.object().keys({
    assetId: Joi.string().custom(objectId).required(),
  }),
  body: Joi.object().keys({
    reason: Joi.string().trim().min(3).max(500).required(),
  }),
};

// proapps deletes an asset on its side and asks this app to follow; it already checked its own activity
module.exports.deleteAssetByExternalId = {
  params: Joi.object().keys({
    externalId: Joi.string().trim().max(100).required(),
  }),
  body: Joi.object().keys({
    reason: Joi.string().trim().min(3).max(500).default('Dihapus dari Proapps'),
  }),
};

module.exports.disposalPreview = {
  params: Joi.object().keys({
    assetId: Joi.string().custom(objectId).required(),
  }),
  query: Joi.object().keys({
    disposalDate: Joi.date().iso().max('now').required(),
    // 0 when the asset is scrapped
    disposalPrice: money.default(0),
  }),
};

module.exports.disposeAsset = {
  params: Joi.object().keys({
    assetId: Joi.string().custom(objectId).required(),
  }),
  body: Joi.object().keys({
    disposalDate: Joi.date().iso().max('now').required(),
    // 0 when the asset is scrapped
    disposalPrice: money.required(),
    proceedsAccount: Joi.string().custom(objectId).allow(null, ''),
    gainLossAccount: Joi.string().custom(objectId).allow(null, ''),
  }),
};
