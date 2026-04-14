const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const accountSchema = mongoose.Schema(
  {
    isLocked: {
      type: Boolean,
      default: false,
    },
    isArchived: {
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
    taxType: {
      type: String,
      trim: true,
      default: null,
    },
    accountNumber: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CategoryAccount',
      autopopulate: true,
    },
    headAccount: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      autopopulate: true,
    },
    subAccount: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Account',
        autopopulate: true,
      },
    ],
    desc: {
      type: String,
      trim: true,
      default: null,
    },
    amount: {
      type: Number,
      default: 0,
    },
    debit: {
      type: Number,
      default: 0,
    },
    credit: {
      type: Number,
      default: 0,
    },
    isContra: {
      type: Boolean,
      default: false,
    },
    isAllUser: {
      type: Boolean,
      default: true,
    },
    allowedUsers: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    allowedRoles: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Role',
      },
    ],
    isBankAndCash: {
      type: Boolean,
      default: false,
    },
    level: {
      type: String,
      enum: ['master', 'sub', 'header'],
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
 * @param {string} accountNumber
 * @param {ObjectId} [accountId]
 * @returns {Promise<boolean>}
 */
accountSchema.statics.isAccountNumberExist = async function (accountNumber, accountId = null) {
  const account = await this.findOne({ accountNumber, _id: { $ne: accountId } });
  return !!account;
};

/**
 * Get the maximum account number for a given category and site
 * @param {ObjectId} categoryId
 * @param {ObjectId} siteId
 * @returns {Promise<string|null>}
 */
accountSchema.statics.getMaxAccountNumber = async function (categoryId, siteId) {
  const result = await this.findOne(
    { category: categoryId, site: siteId },
    { accountNumber: 1 },
    { sort: { accountNumber: -1 } }
  ).lean();
  return result ? result.accountNumber : null;
};

// Automatically exclude soft-deleted documents from find queries
accountSchema.pre('find', function () {
  this.where({ deleted: false });
});

accountSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

accountSchema.pre('findById', function () {
  this.where({ deleted: false });
});

/**
 * @typedef Site
 */

const Account = mongoose.model('Account', accountSchema);

module.exports = { Account, accountSchema };
