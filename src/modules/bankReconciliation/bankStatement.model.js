const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const bankStatementSchema = mongoose.Schema(
  {
    account: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      required: true,
      autopopulate: true,
    },
    date: {
      type: Date,
      required: true,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    amount: {
      // Positive for credit/inflow, negative for debit/outflow
      type: Number,
      required: true,
    },
    reference: {
      type: String,
      trim: true,
      default: '',
    },
    isReconciled: {
      type: Boolean,
      default: false,
    },
    matchedJournalDetail: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransactionDetail',
      default: null,
      autopopulate: true,
    },
    reconciliationMatch: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ReconciliationMatch',
      default: null,
      autopopulate: false,
    },
    site: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Site',
      required: true,
      autopopulate: true,
    },
  },
  {
    timestamps: true,
  }
);

bankStatementSchema.plugin(toJSON);
bankStatementSchema.plugin(paginate);
bankStatementSchema.plugin(autoPopulate);
bankStatementSchema.plugin(mongooseDelete, {
  deletedAt: true,
});

const BankStatement = mongoose.model('BankStatement', bankStatementSchema);

module.exports = { BankStatement, bankStatementSchema };
