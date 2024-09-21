const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const accountSchema = mongoose.Schema(
  {
    isLocked: {
      type: Boolean,
      default: false,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    type: {
      type: String,
      trim: true,
    },
    accountNumber: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      required: true,
      trim: true,
    },
    headAccount: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
    },
    subAccount: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Account',
        autopopulate: true,
      },
    ],
    Desc: {
      type: String,
      trim: true,
    },
    amount: {
      type: Number,
      default: 0,
    },
    draftAmount: {
      type: Number,
      default: 0,
    },
    isPublished: {
      type: Boolean,
      default: false,
    },
    amountPeriod: {
      type: Date,
    },
    isAllUser: {
      type: Boolean,
      default: true,
    },
    level: {
      type: String,
      default: 'master',
    },
    reconciliationDetail: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'ReconciliationDetail',
        autopopulate: true,
      },
    ],
    journals: [
      {
        type: mongoose.Schema.Types.Map,
        trim: true,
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
accountSchema.plugin(toJSON);
accountSchema.plugin(paginate);
accountSchema.plugin(autoPopulate);
accountSchema.plugin(mongooseDelete, {
  deletedAt: true,
});

/**
 * Check if accountNumber is taken
 * @param {string} accountNumber - The site's accessKey
 * @returns {Promise<boolean>}
 */
accountSchema.statics.isAccountNumberExist = async function (accountNumber) {
  const account = await this.findOne({ accountNumber });
  return !!account;
};

/**
 * @typedef Site
 */

const Account = mongoose.model('Account', accountSchema);

module.exports = { Account, accountSchema };
