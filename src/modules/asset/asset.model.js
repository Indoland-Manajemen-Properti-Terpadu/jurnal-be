const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const ASSET_STATUS = ['pending', 'active', 'fully_depreciated', 'disposed'];
const { ASSET_CONDITION } = require('./asset.info');
const { DISPOSAL_TYPE } = require('./asset.constant');

// vendor as free text, the way proapps keeps it
const vendorSchema = mongoose.Schema(
  {
    name: { type: String, trim: true, default: null },
    phone: { type: String, trim: true, default: null },
    email: { type: String, trim: true, default: null },
    address: { type: String, trim: true, default: null },
  },
  { _id: false }
);

const scheduleRowSchema = mongoose.Schema(
  {
    // calendar year; `months` of it are depreciated (the first and last year are usually partial)
    year: { type: Number, required: true },
    months: { type: Number, default: 12 },
    beginning: { type: Number, required: true },
    expense: { type: Number, required: true },
    accumulated: { type: Number, required: true },
    ending: { type: Number, required: true },
  },
  { _id: false }
);

/**
 * Fixed asset. proapps pushes master data (name, code, category, cost, date) through `POST /v1/assets/sync`
 * and the asset starts as `pending`. This app owns the accounting: COA accounts, depreciation and journals.
 */
const assetSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    externalId: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    categoryCode: { type: String, trim: true, default: null },
    categoryName: { type: String, trim: true, default: null },
    acquisitionDate: { type: Date, required: true },
    acquisitionCost: { type: Number, required: true },
    residualValue: { type: Number, default: 0 },
    usefulLifeYears: { type: Number, default: 0 },
    depreciationMethod: { type: String, enum: ['straight_line', 'double_declining', 'none'], default: 'straight_line' },
    accumulatedDepreciation: { type: Number, default: 0 },
    netBookValue: { type: Number, required: true },
    status: { type: String, enum: ASSET_STATUS, default: 'pending' },
    source: { type: String, enum: ['proapps', 'jurnal'], default: 'proapps' },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null, autopopulate: false },
    depreciationStartDate: { type: Date, default: null },
    // depreciation already booked before the asset was activated here (asset bought earlier)
    openingAccumulatedDepreciation: { type: Number, default: 0 },
    // remaining-life schedule for an opening asset imported after it has already been used
    depreciationRemainderMonths: { type: Number, default: null },
    depreciationRemainderStartDate: { type: Date, default: null },
    // percent of the cost per year: 100 / life for straight line, 200 / life for double declining
    depreciationRatePerYear: { type: Number, default: 0 },
    tags: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tag', autopopulate: true }],
    assetAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null, autopopulate: false },
    accumDeprAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null, autopopulate: false },
    deprExpenseAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null, autopopulate: false },
    creditAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null, autopopulate: false },
    disposalProceedsAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null, autopopulate: false },
    disposalGainLossAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null, autopopulate: false },
    monthlyEstimate: { type: Number, default: 0 },
    schedule: { type: [scheduleRowSchema], default: [] },
    disposalDate: { type: Date, default: null },
    disposalPrice: { type: Number, default: null },
    disposalGainLoss: { type: Number, default: null },
    // last month (YYYY-MM) whose depreciation was booked as a journal; accumulatedDepreciation follows it
    depreciatedThrough: { type: String, default: null },
    // a deleted asset (entered by mistake): who deleted it and why
    deleteReason: { type: String, trim: true, default: null },
    deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, autopopulate: false },
    // why the asset left the books, and the approved berita acara behind a write-off (damaged / lost)
    disposalType: { type: String, enum: [...DISPOSAL_TYPE, null], default: null },
    disposalReport: { type: mongoose.Schema.Types.ObjectId, ref: 'AssetReport', default: null, autopopulate: false },
    notes: { type: String, trim: true, default: null },
    // descriptive data kept by proapps (or entered here for assets created here); shown on the asset's journals
    brand: { type: String, trim: true, default: null },
    modelType: { type: String, trim: true, default: null },
    serialNumber: { type: String, trim: true, default: null },
    warrantyUntil: { type: Date, default: null },
    condition: { type: String, enum: [...ASSET_CONDITION, null], default: null },
    // tower - floor - room as text; the tower/floor/room masters live in proapps
    location: { type: String, trim: true, default: null },
    personInCharge: { type: String, trim: true, default: null },
    vendor: { type: vendorSchema, default: null },
    // supplier contact behind the vendor text; the text is a copy kept for proapps and the journals
    vendorContact: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', default: null, autopopulate: false },
    // absolute links to the photos (max 5), not copies of the files
    photos: { type: [String], default: [] },
    syncedAt: { type: Date, default: Date.now },
    // last status call to proapps; `proappsSyncError` is set while it keeps failing
    proappsSyncedAt: { type: Date, default: null },
    proappsSyncError: { type: String, default: null },
  },
  { timestamps: true }
);

assetSchema.index({ site: 1, externalId: 1 }, { unique: true, partialFilterExpression: { deleted: false } });
assetSchema.index({ site: 1, status: 1 });

assetSchema.plugin(toJSON);
assetSchema.plugin(paginate);
assetSchema.plugin(autoPopulate);
assetSchema.plugin(mongooseDelete, { deletedAt: true });

assetSchema.pre('find', function () {
  this.where({ deleted: false });
});

assetSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

const Asset = mongoose.model('Asset', assetSchema);

module.exports = { Asset, assetSchema, ASSET_STATUS };
