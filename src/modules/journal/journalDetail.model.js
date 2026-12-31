const mongoose = require('mongoose');
const { toJSON, autoPopulate, mongooseDelete } = require('../../models/plugins');

const journalTransactionDetailSchema = mongoose.Schema(
  {
    account: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      autopopulate: true,
    },
    transactionType: {
      type: String,
      enum: ['DEFAULT', 'OPENING_BALANCE', 'EXPENSE', 'CLOSING'],
      trim: true,
      default: 'DEFAULT',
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
    balance: {
      type: Number,
      default: 0,
      trim: true,
    },
    equityMovement: { type: String, enum: ['capital_contribution', 'owner_distribution'], default: undefined },
    isRestricted: { type: Boolean, default: false },
    isReconciled: {
      type: Boolean,
      default: false,
    },
    isOpeningBalance: {
      type: Boolean,
      default: false,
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

journalTransactionDetailSchema.index({ site: 1, account: 1, transactionDate: 1, deleted: 1 });
journalTransactionDetailSchema.index({ site: 1, deleted: 1, transactionDate: 1 });
// The aging report checks what changed since it was calculated.
journalTransactionDetailSchema.index({ site: 1, updatedAt: 1 });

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
