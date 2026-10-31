const mongoose = require('mongoose');
const { toJSON, paginate, mongooseDelete } = require('../../models/plugins');
const { COUNT_STATUS, VARIANCE_TYPE } = require('./pettyCash.constant');

const { ObjectId } = mongoose.Schema.Types;

/** Berita Acara Opname: physical cash count of a fund. */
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
    totalPhysicalCash: { type: Number, required: true },
    pendingVoucherTotal: { type: Number, required: true },
    outstandingAdvanceTotal: { type: Number, default: 0 },
    expectedCash: { type: Number, required: true },
    // signed: negative = short
    varianceAmount: { type: Number, required: true },
    varianceType: { type: String, enum: Object.values(VARIANCE_TYPE), required: true },
    reason: { type: String, trim: true, default: null, maxlength: 500 },
    status: { type: String, enum: Object.values(COUNT_STATUS), default: COUNT_STATUS.DRAFT },
    submittedAt: { type: Date, default: null },
    approvedBy: { type: ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    rejectedBy: { type: ObjectId, ref: 'User', default: null },
    rejectedAt: { type: Date, default: null },
    rejectedReason: { type: String, trim: true, default: null, maxlength: 255 },
    settledByReimbursement: { type: ObjectId, ref: 'PettyCashReimbursement', default: null },
  },
  { timestamps: true }
);

pettyCashCountSchema.index({ site: 1, countNumber: 1 }, { unique: true });
pettyCashCountSchema.index({ site: 1, fund: 1, status: 1 });

pettyCashCountSchema.plugin(toJSON);
pettyCashCountSchema.plugin(paginate);
pettyCashCountSchema.plugin(mongooseDelete, { deletedAt: true });

pettyCashCountSchema.pre('find', function () {
  this.where({ deleted: false });
});

pettyCashCountSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

const PettyCashCount = mongoose.model('PettyCashCount', pettyCashCountSchema);

module.exports = { PettyCashCount, pettyCashCountSchema };
