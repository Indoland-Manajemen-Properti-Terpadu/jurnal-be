const mongoose = require('mongoose');
const { toJSON, paginate, mongooseDelete } = require('../../models/plugins');
const { approvalFields } = require('../approval/approval.fields');
const { approvalView } = require('../approval/approval.engine');
const { CASH_POCKET, VOUCHER_STATUS, VOUCHER_SOURCE } = require('./pettyCash.constant');
const { approvalNotifyPlugin } = require('../notification/approvalNotify.plugin');

const { ObjectId } = mongoose.Schema.Types;

/** Expense line, shared by vouchers and cash advance settlements. */
const expenseLineSchema = mongoose.Schema(
  {
    lineNo: { type: Number, required: true },
    // required on vouchers; a cash advance settlement line may wait for the custodian or Finance to set it
    expenseAccount: { type: ObjectId, ref: 'Account', default: null },
    description: { type: String, trim: true, default: '', maxlength: 255 },
    // before tax
    amount: { type: Number, required: true, min: 0 },
    // only allowed when the voucher has a tax invoice number (faktur pajak)
    tax: { type: ObjectId, ref: 'Tax', default: null },
    taxAmount: { type: Number, default: 0, min: 0 },
    taxInclusive: { type: Boolean, default: false },
    tags: [{ type: ObjectId, ref: 'Tag' }],
  },
  { _id: false }
);

const pettyCashVoucherSchema = mongoose.Schema(
  {
    site: { type: ObjectId, ref: 'Site', required: true },
    fund: { type: ObjectId, ref: 'PettyCashFund', required: true },
    voucherNumber: { type: String, default: null, trim: true },
    source: { type: String, enum: Object.values(VOUCHER_SOURCE), default: VOUCHER_SOURCE.DIRECT },
    // cash advance this voucher accounts for (source = ADVANCE)
    advance: { type: ObjectId, ref: 'PettyCashAdvance', default: null },
    // Present only when the expense was posted before reimbursement; old vouchers remain unposted.
    expenseJournal: { type: ObjectId, ref: 'JournalTransaction', default: null },
    transactionDate: { type: Date, required: true },
    // pocket the money was paid from
    pocket: { type: String, default: CASH_POCKET },
    beneficiary: { type: String, trim: true, required: true, maxlength: 150 },
    description: { type: String, trim: true, default: '' },
    receiptNumber: { type: String, trim: true, default: null, maxlength: 100 },
    taxInvoiceNumber: { type: String, trim: true, default: null, maxlength: 50 },
    vendorTaxId: { type: String, trim: true, default: null, maxlength: 30 },
    pphDeclaration: { type: String, enum: ['NOT_REQUIRED', 'REQUIRED'], default: null },
    lines: { type: [expenseLineSchema], default: [] },
    totalAmount: { type: Number, required: true, min: 0.01 },
    status: { type: String, enum: Object.values(VOUCHER_STATUS), default: VOUCHER_STATUS.DRAFT },
    requestedBy: { type: ObjectId, ref: 'User', required: true },
    // approvalPlan / approvalStage / approvals: see `approvalFields` (Settings > Alur Persetujuan)
    ...approvalFields,
    submittedAt: { type: Date, default: null },
    approvedBy: { type: ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    rejectedBy: { type: ObjectId, ref: 'User', default: null },
    rejectedAt: { type: Date, default: null },
    rejectedReason: { type: String, trim: true, default: null, maxlength: 255 },
    financeVerifiedBy: { type: ObjectId, ref: 'User', default: null },
    financeVerifiedAt: { type: Date, default: null },
    pphReviewedAt: { type: Date, default: null },
    voidedBy: { type: ObjectId, ref: 'User', default: null },
    voidedAt: { type: Date, default: null },
    voidReason: { type: String, trim: true, default: null, maxlength: 255 },
    reimbursement: { type: ObjectId, ref: 'PettyCashReimbursement', default: null },
    correctionJournals: [
      {
        journal: { type: ObjectId, ref: 'JournalTransaction' },
        date: Date,
        by: { type: ObjectId, ref: 'User' },
        reason: String,
      },
    ],
    updatedBy: { type: ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

pettyCashVoucherSchema.index(
  { site: 1, voucherNumber: 1 },
  { unique: true, partialFilterExpression: { voucherNumber: { $type: 'string' } } }
);
pettyCashVoucherSchema.index({ site: 1, fund: 1, status: 1 });
pettyCashVoucherSchema.index({ fund: 1, receiptNumber: 1 });

// `approvalStage` is absent when the document is populated with a narrow `select`; skip it then
pettyCashVoucherSchema.options.toJSON = {
  transform: (doc, ret) => {
    if (ret.approvalStage !== undefined) ret.pendingApprovers = approvalView(ret).pendingApprovers; // eslint-disable-line no-param-reassign
    return ret;
  },
};
pettyCashVoucherSchema.plugin(toJSON);
pettyCashVoucherSchema.plugin(paginate);
pettyCashVoucherSchema.plugin(mongooseDelete, { deletedAt: true });

pettyCashVoucherSchema.pre('find', function () {
  this.where({ deleted: false });
});

pettyCashVoucherSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

pettyCashVoucherSchema.plugin(approvalNotifyPlugin, {
  label: 'Voucher kas kecil',
  numberField: 'voucherNumber',
  link: (d) => `/petty-cash/vouchers/${d.id}`,
});
const PettyCashVoucher = mongoose.model('PettyCashVoucher', pettyCashVoucherSchema);

module.exports = { PettyCashVoucher, pettyCashVoucherSchema, expenseLineSchema };
