const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate } = require('../../models/plugins');
const { CASH_ADVANCE_STATUS } = require('./cashAdvance.constant');

const userRef = { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false };
const eventSchema = mongoose.Schema(
  {
    action: { type: String, required: true, trim: true },
    by: { ...userRef, autopopulate: true, required: true },
    at: { type: Date, default: Date.now, required: true },
    note: { type: String, trim: true, default: '' },
    amount: { type: Number, min: 0, default: null },
    reference: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { _id: false }
);

const cashAdvanceSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    dueDate: { type: Date, required: true },
    requester: { ...userRef, autopopulate: true, required: true },
    beneficiary: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true, autopopulate: true },
    purpose: { type: String, required: true, trim: true, maxlength: 1000 },
    requestedAmount: { type: Number, required: true, min: 0.01 },
    approvedAmount: { type: Number, default: 0, min: 0 },
    disbursedAmount: { type: Number, default: 0, min: 0 },
    usedAmount: { type: Number, default: 0, min: 0 },
    refundedAmount: { type: Number, default: 0, min: 0 },
    reimbursementDueAmount: { type: Number, default: 0, min: 0 },
    reimbursedAmount: { type: Number, default: 0, min: 0 },
    advanceAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
    employeePayableAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
    status: { type: String, enum: Object.values(CASH_ADVANCE_STATUS), default: CASH_ADVANCE_STATUS.DRAFT },
    payoutRequests: [{ type: mongoose.Schema.Types.ObjectId, ref: 'PurchasePaymentRequest', autopopulate: false }],
    reimbursementRequests: [{ type: mongoose.Schema.Types.ObjectId, ref: 'PurchasePaymentRequest', autopopulate: false }],
    expenses: [{ type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseBill', autopopulate: false }],
    refundJournals: [{ type: mongoose.Schema.Types.ObjectId, ref: 'JournalTransaction', autopopulate: false }],
    verifiedAt: { type: Date, default: null },
    verifiedBy: userRef,
    cancelledAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
    attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
    history: { type: [eventSchema], default: [] },
    createdBy: userRef,
    updatedBy: userRef,
  },
  { timestamps: true, optimisticConcurrency: true }
);

cashAdvanceSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
cashAdvanceSchema.index({ site: 1, requester: 1, transactionDate: -1 });
cashAdvanceSchema.index({ site: 1, status: 1, dueDate: 1 });
cashAdvanceSchema.plugin(toJSON);
cashAdvanceSchema.plugin(paginate);
cashAdvanceSchema.plugin(autoPopulate);

const CashAdvance = mongoose.models.CashAdvance || mongoose.model('CashAdvance', cashAdvanceSchema);
module.exports = { CashAdvance, cashAdvanceSchema };
