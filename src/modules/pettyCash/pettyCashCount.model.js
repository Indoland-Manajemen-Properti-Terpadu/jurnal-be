const mongoose = require('mongoose');
const { toJSON, paginate, mongooseDelete } = require('../../models/plugins');
const { approvalFields } = require('../approval/approval.fields');
const { approvalView } = require('../approval/approval.engine');
const { COUNT_STATUS, VARIANCE_TYPE } = require('./pettyCash.constant');
const { approvalNotifyPlugin } = require('../notification/approvalNotify.plugin');

const { ObjectId } = mongoose.Schema.Types;

/** Count result of one pocket: cash is counted by denomination, non-cash pockets by their reported balance. */
const pocketResultSchema = mongoose.Schema(
  {
    pocket: { type: String, required: true },
    name: { type: String, default: '' },
    type: { type: String, required: true },
    // cash book balance at the count, and the part of it that is an earlier, not yet settled variance
    bookBalance: { type: Number, required: true },
    expected: { type: Number, required: true },
    counted: { type: Number, required: true },
    // signed: negative = short
    variance: { type: Number, required: true },
  },
  { _id: false }
);

/** Berita Acara Opname: physical cash count of a fund (cash by denomination, non-cash by balance). */
const pettyCashCountSchema = mongoose.Schema(
  {
    site: { type: ObjectId, ref: 'Site', required: true },
    fund: { type: ObjectId, ref: 'PettyCashFund', required: true },
    countNumber: { type: String, required: true, trim: true },
    countedAt: { type: Date, required: true },
    countedBy: { type: ObjectId, ref: 'User', required: true },
    witnessedBy: { type: ObjectId, ref: 'User', default: null },
    custodian: { type: ObjectId, ref: 'User', required: true },
    custodianName: { type: String, trim: true, default: '' },
    // { "100000": 12, ..., coins: { "500": 3 } }
    denominations: { type: mongoose.Schema.Types.Mixed, default: {} },
    // cash pocket counted by denomination
    totalPhysicalCash: { type: Number, required: true },
    // all pockets: cash + reported non-cash balances
    totalCounted: { type: Number, default: null },
    pocketResults: { type: [pocketResultSchema], default: [] },
    pendingVoucherTotal: { type: Number, required: true },
    outstandingAdvanceTotal: { type: Number, default: 0 },
    expectedCash: { type: Number, required: true },
    // signed: negative = short
    varianceAmount: { type: Number, required: true },
    varianceType: { type: String, enum: Object.values(VARIANCE_TYPE), required: true },
    reason: { type: String, trim: true, default: null, maxlength: 500 },
    status: { type: String, enum: Object.values(COUNT_STATUS), default: COUNT_STATUS.DRAFT },
    // approvalPlan / approvalStage / approvals: see `approvalFields` (Settings > Alur Persetujuan)
    ...approvalFields,
    submittedAt: { type: Date, default: null },
    approvedBy: { type: ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    rejectedBy: { type: ObjectId, ref: 'User', default: null },
    rejectedAt: { type: Date, default: null },
    rejectedReason: { type: String, trim: true, default: null, maxlength: 255 },
    cancelledBy: { type: ObjectId, ref: 'User', default: null },
    cancelledAt: { type: Date, default: null },
    cancelledReason: { type: String, trim: true, default: null, maxlength: 255 },
    settledByReimbursement: { type: ObjectId, ref: 'PettyCashReimbursement', default: null },
  },
  { timestamps: true }
);

pettyCashCountSchema.index({ site: 1, countNumber: 1 }, { unique: true });
pettyCashCountSchema.index({ site: 1, fund: 1, status: 1 });

// `approvalStage` is absent when the document is populated with a narrow `select`; skip it then
// (`canDecide` needs the user: services add it with `common.withApprovalView`)
pettyCashCountSchema.options.toJSON = {
  transform: (doc, ret) => {
    if (ret.approvalStage !== undefined) ret.pendingApprovers = approvalView(ret).pendingApprovers; // eslint-disable-line no-param-reassign
    return ret;
  },
};
pettyCashCountSchema.plugin(toJSON);
pettyCashCountSchema.plugin(paginate);
pettyCashCountSchema.plugin(mongooseDelete, { deletedAt: true });

pettyCashCountSchema.pre('find', function () {
  this.where({ deleted: false });
});

pettyCashCountSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

pettyCashCountSchema.plugin(approvalNotifyPlugin, {
  label: 'Hitung kas kecil',
  numberField: 'countNumber',
  link: (d) => `/petty-cash/counts/${d.id}`,
});
const PettyCashCount = mongoose.model('PettyCashCount', pettyCashCountSchema);

module.exports = { PettyCashCount, pettyCashCountSchema };
