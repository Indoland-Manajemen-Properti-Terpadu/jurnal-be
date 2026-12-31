const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { TRANSACTION_TYPES } = require('./journal.constant');

const journalTransactionSchema = mongoose.Schema(
  {
    transactionNumber: {
      type: Number,
      trim: true,
    },
    // custom transaction number typed by the user (e.g. "QA-JRNL-001"); null = only the auto number
    referenceNumber: {
      type: String,
      trim: true,
      default: null,
    },
    transactionDate: {
      type: Date,
      trim: true,
    },
    transactionType: {
      type: String,
      enum: TRANSACTION_TYPES,
      trim: true,
      default: 'DEFAULT',
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'VOID', 'REVERSAL'],
      default: 'ACTIVE',
    },
    reversedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransaction',
      default: null,
    },
    reverses: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransaction',
      default: null,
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
    tags: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tag',
        autopopulate: true,
      },
    ],
    notes: {
      type: String,
      trim: true,
    },
    // module that created this journal automatically (e.g. `PETTY_CASH_REIMBURSEMENT`); null = manual journal
    sourceType: {
      type: String,
      trim: true,
      default: null,
    },
    sourceId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    // idempotency key sent by an external app (e.g. proapps asset sync); null = journal not created externally
    externalId: {
      type: String,
      trim: true,
      default: null,
    },
    importInfo: {
      performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      performedByName: String,
      importedAt: Date,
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

journalTransactionSchema.index({ transactionDetail: 1 });
journalTransactionSchema.index(
  { site: 1, sourceType: 1, sourceId: 1 },
  { partialFilterExpression: { sourceType: { $type: 'string' } } }
);
journalTransactionSchema.index(
  { site: 1, transactionType: 1, status: 1, deleted: 1 },
  { partialFilterExpression: { transactionType: 'OPENING_BALANCE' } }
);
journalTransactionSchema.index(
  { site: 1, externalId: 1 },
  { unique: true, partialFilterExpression: { externalId: { $type: 'string' } } }
);

// a custom number is unique per site, ignoring case; soft-deleted journals free their number
journalTransactionSchema.index(
  { site: 1, referenceNumber: 1 },
  {
    unique: true,
    collation: { locale: 'en', strength: 2 },
    partialFilterExpression: { referenceNumber: { $type: 'string' }, deleted: false },
  }
);
// The aging report checks what changed since it was calculated.
journalTransactionSchema.index({ site: 1, updatedAt: 1 });

const journalTransactionSequenceSchema = mongoose.Schema({
  site: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Site',
    required: true,
  },
  sequence: {
    type: Number,
    required: true,
    min: 0,
  },
});

journalTransactionSequenceSchema.index({ site: 1 }, { unique: true });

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
const JournalTransactionSequence = mongoose.model('JournalTransactionSequence', journalTransactionSequenceSchema);

module.exports = {
  JournalTransaction,
  journalTransactionSchema,
  JournalTransactionSequence,
  journalTransactionSequenceSchema,
};
