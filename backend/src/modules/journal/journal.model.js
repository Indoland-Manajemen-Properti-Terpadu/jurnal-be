const mongoose = require('mongoose');
const { toJSON, autoPopulate, paginate } = require('../../models/plugins');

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
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
journalTransactionSchema.plugin(toJSON);
journalTransactionSchema.plugin(autoPopulate);
journalTransactionSchema.plugin(paginate);

/**
 * @typedef JournalTransaction
 */
const JournalTransaction = mongoose.model('JournalTransaction', journalTransactionSchema);

module.exports = { JournalTransaction, journalTransactionSchema };
