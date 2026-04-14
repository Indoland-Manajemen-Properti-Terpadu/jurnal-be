const mongoose = require('mongoose');
const { toJSON, autoPopulate } = require('../../models/plugins');

const accountDraftLogSchema = mongoose.Schema(
  {
    action: {
      type: String,
      enum: ['PUBLISH', 'UPDATE'],
      required: true,
    },
    accountDraft: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AccountDraft',
      required: true,
    },
    period: {
      type: Date,
      required: true,
    },
    publishedDate: {
      type: Date,
      required: true,
    },
    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      autopopulate: false,
    },
    balances: [
      {
        account: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Account',
        },
        debit: {
          type: Number,
          default: 0,
        },
        credit: {
          type: Number,
          default: 0,
        },
      },
    ],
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

accountDraftLogSchema.plugin(toJSON);
accountDraftLogSchema.plugin(autoPopulate);

/**
 * @typedef AccountDraftLog
 */
const AccountDraftLog = mongoose.model('AccountDraftLog', accountDraftLogSchema);

module.exports = { AccountDraftLog, accountDraftLogSchema };
