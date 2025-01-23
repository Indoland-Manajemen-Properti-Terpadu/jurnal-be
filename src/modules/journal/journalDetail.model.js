const mongoose = require('mongoose');
const { toJSON, autoPopulate, mongooseDelete } = require('../../models/plugins');

const journalTransactionDetailSchema = mongoose.Schema(
  {
    account: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      autopopulate: true,
    },
    transactionDate: {
      type: Date,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },
    debit: {
      type: Number,
      trim: true,
    },
    credit: {
      type: Number,
      trim: true,
    },
    isOpeningBalance: {
      type: Boolean,
      trim: true,
    },
    reconciled: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BankStatement',
      autopopulate: false,
      default: null,
    },
    site: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Site',
      autopopulate: true,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
journalTransactionDetailSchema.plugin(toJSON);
journalTransactionDetailSchema.plugin(autoPopulate);
journalTransactionDetailSchema.plugin(mongooseDelete, {
  deletedAt: true,
});

/**
 * @typedef JournalTransactionDetail
 */
const JournalTransactionDetail = mongoose.model('JournalTransactionDetail', journalTransactionDetailSchema);

module.exports = { JournalTransactionDetail, journalTransactionDetailSchema };
