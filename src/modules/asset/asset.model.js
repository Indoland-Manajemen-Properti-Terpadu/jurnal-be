const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const ASSET_STATUS = ['active', 'fully_depreciated', 'disposed'];

const scheduleRowSchema = mongoose.Schema(
  {
    year: { type: Number, required: true },
    beginning: { type: Number, required: true },
    expense: { type: Number, required: true },
    accumulated: { type: Number, required: true },
    ending: { type: Number, required: true },
  },
  { _id: false }
);

/**
 * Read model of a fixed asset. proapps owns the register and every calculation; it pushes snapshots
 * through `POST /v1/assets/sync`, so nothing here is computed or edited in this app.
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
    status: { type: String, enum: ASSET_STATUS, default: 'active' },
    monthlyEstimate: { type: Number, default: 0 },
    schedule: { type: [scheduleRowSchema], default: [] },
    disposalDate: { type: Date, default: null },
    disposalPrice: { type: Number, default: null },
    disposalGainLoss: { type: Number, default: null },
    notes: { type: String, trim: true, default: null },
    syncedAt: { type: Date, default: Date.now },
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
