const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const reconciliationMatchSchema = mongoose.Schema(
  {
    bankStatements: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'BankStatement',
        autopopulate: false,
      },
    ],
    journalDetails: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'JournalTransactionDetail',
        autopopulate: false,
      },
    ],
    totalMatchedAmount: {
      type: Number,
      required: true,
    },
    matchedAt: {
      type: Date,
      default: Date.now,
    },
    matchedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
    site: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Site',
      required: true,
      autopopulate: false,
    },
  },
  {
    timestamps: true,
  }
);

// Index untuk efficient queries
reconciliationMatchSchema.index({ bankStatements: 1, site: 1 });
reconciliationMatchSchema.index({ matchedAt: -1 });

reconciliationMatchSchema.plugin(toJSON);
reconciliationMatchSchema.plugin(paginate);
reconciliationMatchSchema.plugin(autoPopulate);
reconciliationMatchSchema.plugin(mongooseDelete, {
  deletedAt: true,
});

const ReconciliationMatch = mongoose.model('ReconciliationMatch', reconciliationMatchSchema);

module.exports = { ReconciliationMatch, reconciliationMatchSchema };
