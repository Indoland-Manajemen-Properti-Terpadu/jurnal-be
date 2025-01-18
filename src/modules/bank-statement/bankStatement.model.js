const mongoose = require('mongoose');
const { toJSON, autoPopulate, paginate } = require('../../models/plugins');

const bankStatementSchema = mongoose.Schema(
  {
    account: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      required: true,
    },
    transactionName: {
      type: String,
      trim: true,
    },
    transactionDate: {
      type: Date,
      trim: true,
    },
    debit: {
      type: Number,
      trim: true,
      default: 0,
    },
    credit: {
      type: Number,
      trim: true,
      default: 0,
    },
    site: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Site',
      required: true,
      autopopulate: true,
    },
    reconciled: {
      type: Boolean,
      default: false,
    },
    journalTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransaction',
      autopopulate: true,
    }
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
bankStatementSchema.plugin(toJSON);
bankStatementSchema.plugin(autoPopulate);
bankStatementSchema.plugin(paginate);

/**
 * @typedef BankStatement
 */
const BankStatement = mongoose.model('BankStatement', bankStatementSchema);

module.exports = { BankStatement, bankStatementSchema };
