const mongoose = require('mongoose');
const { toJSON, autoPopulate, mongooseDelete } = require('../../models/plugins');

const accountDraftSchema = mongoose.Schema(
  {
    period: {
      type: Date,
      required: true,
      trim: true,
    },
    publishedDate: {
      type: Date,
      trim: true,
      default: null,
    },
    accounts: [
      {
        account: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Account',
          required: true,
          autopopulate: true,
        },
        credit: {
          type: Number,
          default: 0,
        },
        debit: {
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

// add plugin that converts mongoose to json
accountDraftSchema.plugin(toJSON);
accountDraftSchema.plugin(autoPopulate);
accountDraftSchema.plugin(mongooseDelete, {
  deletedAt: true,
});

/**
 * @typedef Site
 */
const AccountDraft = mongoose.model('AccountDraft', accountDraftSchema);

module.exports = { AccountDraft, accountDraftSchema };
