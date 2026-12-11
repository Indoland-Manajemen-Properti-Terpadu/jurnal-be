const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { EXPENSE_PAYMENT_STATUS } = require('./expense.constant');

const ref = (model, extra = {}) => ({ type: mongoose.Schema.Types.ObjectId, ref: model, autopopulate: false, ...extra });

/** Payment of an expense that was recorded as "pay later"; it may pay only part of it. */
const expensePaymentSchema = mongoose.Schema(
  {
    site: ref('Site', { required: true }),
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    expense: ref('Expense', { required: true }),
    amount: { type: Number, required: true, min: 0.01 },
    // cash or bank account the money leaves
    depositAccount: ref('Account', { required: true }),
    paymentMethod: ref('PaymentMethod', { autopopulate: true, default: null }),
    referenceNumber: { type: String, trim: true, default: '' },
    memo: { type: String, trim: true, default: '' },
    status: { type: String, enum: Object.values(EXPENSE_PAYMENT_STATUS), default: EXPENSE_PAYMENT_STATUS.PAID },
    journalTransaction: ref('JournalTransaction', { default: null }),
    voidReason: { type: String, trim: true },
    createdBy: ref('User'),
    updatedBy: ref('User'),
  },
  { timestamps: true }
);

expensePaymentSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
expensePaymentSchema.index({ site: 1, expense: 1, status: 1 });
expensePaymentSchema.index({ site: 1, transactionDate: -1 });

expensePaymentSchema.plugin(toJSON);
expensePaymentSchema.plugin(paginate);
expensePaymentSchema.plugin(autoPopulate);
expensePaymentSchema.plugin(mongooseDelete, { deletedAt: true });

['find', 'findOne', 'countDocuments'].forEach((hook) => {
  expensePaymentSchema.pre(hook, function () {
    this.where({ deleted: false });
  });
});

const ExpensePayment = mongoose.model('ExpensePayment', expensePaymentSchema);

module.exports = { ExpensePayment, expensePaymentSchema };
