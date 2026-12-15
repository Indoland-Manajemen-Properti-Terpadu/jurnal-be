const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { CategoryAccount } = require('../categoryAccount/categoryAccount.model');

const BANK_AND_CASH_CATEGORY_ID = 'KB';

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
    // tax suggested for this account in transaction forms; taken from the site's Tax settings
    defaultTax: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tax',
      default: null,
    },
    accountNumber: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CategoryAccount',
      autopopulate: true,
    },
    // only the id: populating it as well as `subAccount` makes head and subs load each other down to the max depth,
    // and the number of documents grows exponentially with the number of sub accounts
    headAccount: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      autopopulate: false,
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
    depositMaturityDate: { type: Date, default: null },
    isBankAccount: { type: Boolean, default: false },
    isBankAndCash: {
      type: Boolean,
      default: false,
    },
    level: {
      type: String,
      enum: ['master', 'sub', 'header'],
      default: 'master',
    },
    journals: [
      {
        type: mongoose.Schema.Types.Map,
        trim: true,
      },
    ],
    importInfo: {
      performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      performedByName: String,
      importedAt: Date,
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

accountSchema.index({ accountNumber: 1, site: 1 }, { unique: true, partialFilterExpression: { deleted: false } });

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
 * @param {ObjectId} siteId
 * @param {ObjectId} [accountId]
 * @returns {Promise<boolean>}
 */
accountSchema.statics.isAccountNumberExist = async function (accountNumber, siteId, accountId = null) {
  const account = await this.findOne({ accountNumber, site: siteId, _id: { $ne: accountId } });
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

// `isBankAndCash` is never set by callers: it is true exactly when the account's category is Kas & Bank.
accountSchema.pre('validate', async function () {
  if (!this.isNew && !this.isModified('category') && !this.isModified('isBankAndCash')) return;
  const categoryId = this.category && this.category._id ? this.category._id : this.category;
  const category = categoryId
    ? await CategoryAccount.findById(categoryId).setOptions({ autopopulate: false }).session(this.$session())
    : null;
  this.isBankAndCash = category?.categoryID === BANK_AND_CASH_CATEGORY_ID;
});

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
