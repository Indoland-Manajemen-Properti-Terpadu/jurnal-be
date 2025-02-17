const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const journalTransactionSchema = mongoose.Schema(
  {
    transactionNumber: {
      type: Number,
      trim: true,
    },
    transactionDate: {
      type: Date,
      trim: true,
    },
    transactionType: {
      type: String,
      enum: ['DEFAULT', 'OPENING_BALANCE', 'EXPENSE'],
      trim: true,
      default: 'DEFAULT',
    },
    transactionDetail: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'JournalTransactionDetail',
        autopopulate: true,
      },
    ],
    attachments: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Medias',
        autopopulate: true,
        trim: true,
      },
    ],
    notes: {
      type: String,
      trim: true,
    },
    site: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Site',
      required: true,
      autopopulate: true,
    },
    bankStatement: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BankStatement',
      autopopulate: true,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
journalTransactionSchema.plugin(paginate);
journalTransactionSchema.plugin(toJSON);
journalTransactionSchema.plugin(autoPopulate);
journalTransactionSchema.plugin(mongooseDelete, {
  deletedAt: true,
});

/**
 * @typedef JournalTransaction
 */
const JournalTransaction = mongoose.model('JournalTransaction', journalTransactionSchema);

module.exports = { JournalTransaction, journalTransactionSchema };
