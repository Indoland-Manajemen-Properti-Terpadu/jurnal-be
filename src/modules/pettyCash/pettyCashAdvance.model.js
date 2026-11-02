const mongoose = require('mongoose');
const { toJSON, paginate, mongooseDelete } = require('../../models/plugins');
const { ADVANCE_STATUS, CASH_POCKET } = require('./pettyCash.constant');
const { expenseLineSchema } = require('./pettyCashVoucher.model');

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

    approvedBy: { type: ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    rejectedReason: { type: String, trim: true, default: null, maxlength: 255 },
    disbursedBy: { type: ObjectId, ref: 'User', default: null },
    disbursedAt: { type: Date, default: null },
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

pettyCashAdvanceSchema.plugin(toJSON);
pettyCashAdvanceSchema.plugin(paginate);
pettyCashAdvanceSchema.plugin(mongooseDelete, { deletedAt: true });

pettyCashAdvanceSchema.pre('find', function () {
  this.where({ deleted: false });
});

pettyCashAdvanceSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

const PettyCashAdvance = mongoose.model('PettyCashAdvance', pettyCashAdvanceSchema);

module.exports = { PettyCashAdvance, pettyCashAdvanceSchema };
