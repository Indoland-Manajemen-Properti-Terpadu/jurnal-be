const mongoose = require('mongoose');
const { toJSON } = require('../../models/plugins');
const { approvalFields } = require('../approval/approval.fields');
const { REPORT_STATUS, REPORT_TYPE } = require('./assetReport.constant');
const { approvalNotifyPlugin } = require('../notification/approvalNotify.plugin');

// the asset as it was when the report was made, so the document does not change after the asset does
const snapshotSchema = mongoose.Schema(
  {
    code: String,
    name: String,
    categoryName: String,
    location: String,
    brand: String,
    modelType: String,
    serialNumber: String,
    acquisitionDate: Date,
    acquisitionCost: Number,
    accumulatedDepreciation: Number,
    bookValue: Number,
    estimatedGainLoss: Number,
  },
  { _id: false }
);

const assetReportSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    number: { type: String, required: true },
    asset: { type: mongoose.Schema.Types.ObjectId, ref: 'Asset', required: true, autopopulate: false },
    type: { type: String, enum: Object.values(REPORT_TYPE), required: true },
    status: { type: String, enum: Object.values(REPORT_STATUS), default: REPORT_STATUS.PENDING_APPROVAL },
    incidentDate: { type: Date, required: true },
    description: { type: String, required: true, trim: true },
    // photos and documents that back the report (a police report, a sales receipt), uploaded as medias
    attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: false }],
    // received for the asset: the sale price, or an insurance claim or compensation; booked as the disposal price
    proceedsAmount: { type: Number, default: 0 },
    proceedsAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null, autopopulate: false },
    gainLossAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null, autopopulate: false },
    // the signature images (uploaded as medias): the maker's, needed to submit, and one per approval, needed to approve
    makerSignature: { type: mongoose.Schema.Types.ObjectId, ref: 'Medias', default: null, autopopulate: false },
    approvalSignatures: [
      {
        _id: false,
        level: { type: Number, required: true },
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
        media: { type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: false },
      },
    ],
    snapshot: { type: snapshotSchema, required: true },
    // what was booked when the report was approved
    result: {
      accumulatedDepreciation: Number,
      bookValue: Number,
      gainLoss: Number,
    },
    approvedAt: { type: Date },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    ...approvalFields,
  },
  { timestamps: true }
);

assetReportSchema.plugin(toJSON);
assetReportSchema.index({ site: 1, number: 1 }, { unique: true });
assetReportSchema.index({ site: 1, asset: 1, status: 1 });

// running number per site and month
const assetReportCounterSchema = mongoose.Schema({
  _id: { type: String },
  seq: { type: Number, default: 0 },
});

assetReportSchema.plugin(approvalNotifyPlugin, {
  label: 'Laporan aset',
  numberField: 'number',
  link: (d) => `/asset-reports/${d.id}`,
});
const AssetReport = mongoose.model('AssetReport', assetReportSchema);
const AssetReportCounter = mongoose.model('AssetReportCounter', assetReportCounterSchema);

module.exports = { AssetReport, AssetReportCounter };
