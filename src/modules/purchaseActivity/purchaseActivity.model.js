const mongoose = require('mongoose');
const { toJSON } = require('../../models/plugins');
const { ACTIVITY_DOC_TYPE, ACTIVITY_ACTION, ACTIVITY_STAGE } = require('./purchaseActivity.constant');

/**
 * Action log of the purchase documents that are submitted and approved: one entry per action (ajukan, verifikasi,
 * kembalikan, setuju, tolak, batal), kept apart from the document so a rejection that clears the approvals of the
 * document does not lose what happened.
 */
const purchaseActivitySchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    documentType: { type: String, enum: Object.values(ACTIVITY_DOC_TYPE), required: true },
    document: { type: mongoose.Schema.Types.ObjectId, required: true },
    documentNumber: { type: String, default: '' },
    action: { type: String, enum: Object.values(ACTIVITY_ACTION), required: true },
    stage: { type: String, enum: Object.values(ACTIVITY_STAGE), default: ACTIVITY_STAGE.REQUEST },
    // approval level (index) the action is about, the number of levels and the role that filled it
    level: { type: Number, default: null },
    levelName: { type: String, default: null },
    totalLevels: { type: Number, default: null },
    roleId: { type: mongoose.Schema.Types.ObjectId, ref: 'AccessRole', autopopulate: false, default: null },
    roleName: { type: String, default: null },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    at: { type: Date, default: Date.now },
    note: { type: String, trim: true, default: '' },
  },
  { timestamps: false }
);

purchaseActivitySchema.index({ site: 1, documentType: 1, document: 1, at: 1 });

purchaseActivitySchema.plugin(toJSON);

const PurchaseActivity = mongoose.model('PurchaseActivity', purchaseActivitySchema);

module.exports = { PurchaseActivity, purchaseActivitySchema };
