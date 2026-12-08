const mongoose = require('mongoose');
const { toJSON } = require('../../models/plugins');
const { approvalFields } = require('../approval/approval.fields');
const { REPORT_STATUS, REPORT_TYPE, REPORT_DOCUMENT_SOURCE } = require('./assetReport.constant');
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
    documentSource: {
      type: String,
      enum: Object.values(REPORT_DOCUMENT_SOURCE),
      default: REPORT_DOCUMENT_SOURCE.GENERATED,
    },
    // Optional BA number assigned by the user's company, separate from ProApps' journal number.
    companyDocumentNumber: { type: String, trim: true, maxlength: 100 },
    // The submitter confirms the uploaded BA already carries the required signatures.
    uploadedDocumentConfirmed: { type: Boolean, default: false },
    // Original signed BA when the submitter chooses to upload their own document.
    sourceDocument: { type: mongoose.Schema.Types.ObjectId, ref: 'Medias', default: null, autopopulate: false },
    incidentDate: { type: Date, required: true },
    description: { type: String, required: true, trim: true },
    // photos and documents that back the report (a police report, a sales receipt), uploaded as medias
    attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: false }],
    // received for the asset: the sale price, or an insurance claim or compensation; booked as the disposal price
    proceedsAmount: { type: Number, default: 0 },
    proceedsAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null, autopopulate: false },
    gainLossAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null, autopopulate: false },
    // Signature images (uploaded as medias): the maker's for generated reports, and one per approval.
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
      journalDate: Date,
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
assetReportSchema.index(
  { site: 1, asset: 1 },
  { unique: true, partialFilterExpression: { status: REPORT_STATUS.PENDING_APPROVAL } }
);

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
