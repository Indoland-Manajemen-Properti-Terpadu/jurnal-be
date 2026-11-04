const mongoose = require('mongoose');
const { toJSON, paginate, mongooseDelete } = require('../../models/plugins');
const { APPROVAL_LEVEL, pendingApproversOf, CASH_POCKET, REIMBURSEMENT_STATUS } = require('./pettyCash.constant');

const { ObjectId } = mongoose.Schema.Types;

const reimbursementItemSchema = mongoose.Schema(
  {
    voucher: { type: ObjectId, ref: 'PettyCashVoucher', required: true },
    amount: { type: Number, required: true },
  },
  { _id: false }
);

/** One approval level given (see `APPROVAL_FLOWS`). */
const approvalSchema = mongoose.Schema(
  {
    level: { type: String, enum: Object.values(APPROVAL_LEVEL), required: true },
    by: { type: ObjectId, ref: 'User', required: true },
    at: { type: Date, required: true },
  },
  { _id: false }
);

const pettyCashReimbursementSchema = mongoose.Schema(
  {
    site: { type: ObjectId, ref: 'Site', required: true },
    fund: { type: ObjectId, ref: 'PettyCashFund', required: true },
    reimbursementNumber: { type: String, required: true, trim: true },
    requestDate: { type: Date, required: true },
    bankAccount: { type: ObjectId, ref: 'Account', required: true },
    // pocket of the fund that receives the money (cash or the petty cash bank account)
    pocket: { type: String, default: CASH_POCKET },
    // approved cash count settled by this reimbursement
    count: { type: ObjectId, ref: 'PettyCashCount', default: null },
    items: { type: [reimbursementItemSchema], default: [] },
    voucherTotal: { type: Number, required: true },
    // signed: negative = short, positive = over
    varianceAmount: { type: Number, default: 0 },
    // bank amount = voucherTotal - varianceAmount
    totalAmount: { type: Number, required: true },
    status: { type: String, enum: Object.values(REIMBURSEMENT_STATUS), default: REIMBURSEMENT_STATUS.SUBMITTED },
    notes: { type: String, trim: true, default: '' },
    submittedBy: { type: ObjectId, ref: 'User', required: true },
    submittedAt: { type: Date, required: true },
    // approval levels of this document, in order (BM then CF, or FINANCE); empty on documents submitted
    // before the setting existed, which follow BM then CF
    approvalFlow: { type: [{ type: String, enum: Object.values(APPROVAL_LEVEL) }], default: [] },
    // next approval level while SUBMITTED; null once approved
    approvalStage: { type: String, enum: Object.values(APPROVAL_LEVEL), default: null },
    approvals: { type: [approvalSchema], default: [] },
    approvedBy: { type: ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    rejectedBy: { type: ObjectId, ref: 'User', default: null },
    rejectedAt: { type: Date, default: null },
    rejectedReason: { type: String, trim: true, default: null, maxlength: 255 },
    cancelledBy: { type: ObjectId, ref: 'User', default: null },
    cancelledAt: { type: Date, default: null },
    disbursedBy: { type: ObjectId, ref: 'User', default: null },
    disbursedAt: { type: Date, default: null },
    // accounting date of the journal
    disbursementDate: { type: Date, default: null },
    journal: { type: ObjectId, ref: 'JournalTransaction', default: null },
  },
  { timestamps: true }
);

pettyCashReimbursementSchema.index({ site: 1, reimbursementNumber: 1 }, { unique: true });
pettyCashReimbursementSchema.index({ site: 1, fund: 1, status: 1 });

// `approvalStage` is absent when the document is populated with a narrow `select`; skip it then
pettyCashReimbursementSchema.options.toJSON = {
  transform: (doc, ret) => {
    if (ret.approvalStage !== undefined) ret.pendingApprovers = pendingApproversOf(ret); // eslint-disable-line no-param-reassign
    return ret;
  },
};
pettyCashReimbursementSchema.plugin(toJSON);
pettyCashReimbursementSchema.plugin(paginate);
pettyCashReimbursementSchema.plugin(mongooseDelete, { deletedAt: true });

pettyCashReimbursementSchema.pre('find', function () {
  this.where({ deleted: false });
});

pettyCashReimbursementSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

const PettyCashReimbursement = mongoose.model('PettyCashReimbursement', pettyCashReimbursementSchema);

module.exports = { PettyCashReimbursement, pettyCashReimbursementSchema };
