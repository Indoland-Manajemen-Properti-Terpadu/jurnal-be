const mongoose = require('mongoose');
const { toJSON, paginate, mongooseDelete } = require('../../models/plugins');
const { approvalFields } = require('../approval/approval.fields');
const { approvalView } = require('../approval/approval.engine');
const { ADVANCE_STATUS, CASH_POCKET } = require('./pettyCash.constant');
const { expenseLineSchema } = require('./pettyCashVoucher.model');
const { approvalNotifyPlugin } = require('../notification/approvalNotify.plugin');

const { ObjectId } = mongoose.Schema.Types;

const statusHistorySchema = mongoose.Schema(
  {
    status: { type: String, enum: Object.values(ADVANCE_STATUS), required: true },
    at: { type: Date, required: true },
    by: { type: ObjectId, ref: 'User', default: null },
    note: { type: String, trim: true, default: null },
  },
  { _id: false }
);

/** Receipts reported by the requester (pertanggungjawaban). */
const settlementSchema = mongoose.Schema(
  {
    beneficiary: { type: String, trim: true, default: '', maxlength: 150 },
    description: { type: String, trim: true, default: '' },
    receiptNumber: { type: String, trim: true, default: null, maxlength: 100 },
    taxInvoiceNumber: { type: String, trim: true, default: null, maxlength: 50 },
    pphDeclaration: { type: String, enum: ['NOT_REQUIRED', 'REQUIRED'], default: null },
    vendorTaxId: { type: String, trim: true, default: null, maxlength: 30 },
    transactionDate: { type: Date, default: null },
    lines: { type: [expenseLineSchema], default: [] },
    actualTotal: { type: Number, default: 0 },
    submittedBy: { type: ObjectId, ref: 'User', default: null },
    submittedAt: { type: Date, default: null },
  },
  { _id: false }
);

/** Cash advance (kasbon): cash handed out before the expense, accounted for later with receipts. */
const pettyCashAdvanceSchema = mongoose.Schema(
  {
    site: { type: ObjectId, ref: 'Site', required: true },
    fund: { type: ObjectId, ref: 'PettyCashFund', required: true },
    advanceNumber: { type: String, required: true, trim: true },
    requester: { type: ObjectId, ref: 'User', required: true },
    requesterName: { type: String, trim: true, default: '' },
    purpose: { type: String, trim: true, required: true, maxlength: 500 },
    requestedAmount: { type: Number, required: true, min: 0.01 },
    // approved amount (may be lower than requested)
    amount: { type: Number, required: true, min: 0.01 },
    status: { type: String, enum: Object.values(ADVANCE_STATUS), required: true },
    // 0 = still open, 1 = finished (ADVANCE_FINAL_STATUSES): lists show finished advances last
    sortRank: { type: Number, default: 0 },
    statusHistory: { type: [statusHistorySchema], default: [] },

    // approval of the request (rule PETTY_CASH_ADVANCE): approvalPlan / approvalStage / approvals
    ...approvalFields,
    approvedBy: { type: ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    rejectedReason: { type: String, trim: true, default: null, maxlength: 255 },
    disbursedBy: { type: ObjectId, ref: 'User', default: null },
    disbursedAt: { type: Date, default: null },
    // Snapshot: subsequent mapping changes must not move the balance of this advance.
    advanceAccount: { type: ObjectId, ref: 'Account', default: null },
    disbursementJournal: { type: ObjectId, ref: 'JournalTransaction', default: null },
    cashSettlementJournals: [{ type: ObjectId, ref: 'JournalTransaction' }],
    settlementJournal: { type: ObjectId, ref: 'JournalTransaction', default: null },
    // pocket the cash or transfer came from (also where leftover cash goes back by default)
    disbursePocket: { type: String, default: CASH_POCKET },
    // deadline to submit the receipts; the requester is blocked once it passes without a submission
    dueAt: { type: Date, default: null },

    settlement: { type: settlementSchema, default: () => ({}) },
    // signed cash already moved when the custodian verified the receipts:
    // positive = leftover returned to the fund, negative = extra paid to the requester
    cashSettledNet: { type: Number, default: 0 },
    custodianVerifiedBy: { type: ObjectId, ref: 'User', default: null },
    custodianVerifiedAt: { type: Date, default: null },
    financeVerifiedBy: { type: ObjectId, ref: 'User', default: null },
    financeVerifiedAt: { type: Date, default: null },
    settlementRejectedReason: { type: String, trim: true, default: null, maxlength: 255 },
    voucher: { type: ObjectId, ref: 'PettyCashVoucher', default: null },
    // Finance verification of the settlement (rule PETTY_CASH_ADVANCE_VERIFY): same shape as the approval fields
    verifyPlan: approvalFields.approvalPlan,
    verifyStage: approvalFields.approvalStage,
    verifications: approvalFields.approvals,

    // never accounted for (e.g. the employee resigned): recorded as an employee receivable
    receivableJournal: { type: ObjectId, ref: 'JournalTransaction', default: null },
    receivableAmount: { type: Number, default: 0 },
    convertedBy: { type: ObjectId, ref: 'User', default: null },
    convertedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

pettyCashAdvanceSchema.index({ site: 1, advanceNumber: 1 }, { unique: true });
pettyCashAdvanceSchema.index({ site: 1, requester: 1, status: 1, dueAt: 1 });
pettyCashAdvanceSchema.index({ site: 1, fund: 1, status: 1 });
pettyCashAdvanceSchema.index({ site: 1, sortRank: 1, createdAt: -1 });

// `approvalStage` is absent when the document is populated with a narrow `select`; skip it then
pettyCashAdvanceSchema.options.toJSON = {
  transform: (doc, ret) => {
    if (ret.approvalStage !== undefined) ret.pendingApprovers = approvalView(ret).pendingApprovers; // eslint-disable-line no-param-reassign
    if (ret.verifyStage !== undefined) {
      // eslint-disable-next-line no-param-reassign
      ret.pendingVerifiers = approvalView({
        approvalPlan: ret.verifyPlan,
        approvalStage: ret.verifyStage,
        approvals: ret.verifications,
      }).pendingApprovers;
      // like the purchase documents, `pendingApprovers` is whoever the advance is waiting for now: in the Finance
      // verification phase that is the verification plan (`pendingVerifiers` keeps the same list)
      if (ret.status === ADVANCE_STATUS.CUSTODIAN_VERIFIED) ret.pendingApprovers = ret.pendingVerifiers; // eslint-disable-line no-param-reassign
    }
    return ret;
  },
};
pettyCashAdvanceSchema.plugin(toJSON);
pettyCashAdvanceSchema.plugin(paginate);
pettyCashAdvanceSchema.plugin(mongooseDelete, { deletedAt: true });

pettyCashAdvanceSchema.pre('find', function () {
  this.where({ deleted: false });
});

pettyCashAdvanceSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

pettyCashAdvanceSchema.plugin(approvalNotifyPlugin, {
  label: 'Uang muka kas kecil',
  numberField: 'advanceNumber',
  link: (d) => `/petty-cash/advances/${d.id}`,
});
const PettyCashAdvance = mongoose.model('PettyCashAdvance', pettyCashAdvanceSchema);

module.exports = { PettyCashAdvance, pettyCashAdvanceSchema };
