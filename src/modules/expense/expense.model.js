const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { EXPENSE_STATUS } = require('./expense.constant');
const { approvalFields } = require('../approval/approval.fields');

const ref = (model, extra = {}) => ({ type: mongoose.Schema.Types.ObjectId, ref: model, autopopulate: false, ...extra });

const lineSchema = mongoose.Schema(
  {
    expenseAccount: ref('Account', { required: true }),
    description: { type: String, trim: true, default: '', maxlength: 255 },
    // before tax
    amount: { type: Number, required: true, min: 0.01 },
    tax: ref('Tax', { default: null }),
    taxAmount: { type: Number, default: 0, min: 0 },
    tags: [ref('Tag')],
  },
  { _id: false }
);

/** Part of the total that goes to another account instead of being paid, e.g. a cash advance taken from a salary. */
const deductionSchema = mongoose.Schema(
  {
    account: ref('Account', { required: true }),
    description: { type: String, trim: true, default: '', maxlength: 255 },
    amount: { type: Number, required: true, min: 0.01 },
  },
  { _id: false }
);

/** An expense is a request until it is approved (Settings > Alur Persetujuan); only then it is journaled. */
const expenseSchema = mongoose.Schema(
  {
    site: ref('Site', { required: true }),
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    // only when paid later
    payLater: { type: Boolean, default: false },
    dueDate: { type: Date, default: null },
    // who receives the money (optional)
    contact: ref('Contact', { autopopulate: true, default: null }),
    paymentMethod: ref('PaymentMethod', { autopopulate: true, default: null }),
    // cash or bank account the money leaves (paid at once)
    depositAccount: ref('Account', { default: null }),
    // accounts payable the expense is booked to (pay later)
    payableAccount: ref('Account', { default: null }),
    referenceNumber: { type: String, trim: true, default: '' },
    lines: { type: [lineSchema], default: [] },
    deductions: { type: [deductionSchema], default: [] },
    subtotal: { type: Number, default: 0, min: 0 },
    taxAmount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, default: 0, min: 0 },
    deductionAmount: { type: Number, default: 0, min: 0 },
    // what is paid: total less deductions
    netAmount: { type: Number, default: 0, min: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    remainingAmount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: Object.values(EXPENSE_STATUS), default: EXPENSE_STATUS.PENDING_APPROVAL },
    // the journal is made when the expense is approved
    journalTransaction: ref('JournalTransaction', { default: null }),
    tags: [ref('Tag')],
    memo: { type: String, trim: true, default: '' },
    attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
    ...approvalFields,
    voidReason: { type: String, trim: true },
    voidedAt: { type: Date },
    voidedBy: ref('User'),
    createdBy: ref('User'),
    updatedBy: ref('User'),
  },
  { timestamps: true }
);

expenseSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
expenseSchema.index({ site: 1, status: 1, transactionDate: -1 });
expenseSchema.index({ site: 1, contact: 1 });
expenseSchema.index({ site: 1, dueDate: 1 });

expenseSchema.plugin(toJSON);
expenseSchema.plugin(paginate);
expenseSchema.plugin(autoPopulate);
expenseSchema.plugin(mongooseDelete, { deletedAt: true });

['find', 'findOne', 'countDocuments'].forEach((hook) => {
  expenseSchema.pre(hook, function () {
    this.where({ deleted: false });
  });
});

const Expense = mongoose.model('Expense', expenseSchema);

module.exports = { Expense, expenseSchema };
