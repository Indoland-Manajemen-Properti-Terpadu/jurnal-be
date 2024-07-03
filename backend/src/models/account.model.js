const mongoose = require('mongoose');
const { toJSON, paginate } = require('./plugins');

const accountSchema = mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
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
    headAccount: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Accounts'
    }],
    subAccount: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Accounts'
    }],
    Desc: {
      type: String,
      trim: true
    },
    isAllUser: {
      type: Boolean,
      default: true,
    },
    level: {
      type: Number,
      default: 1
    }
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
accountSchema.plugin(toJSON);
accountSchema.plugin(paginate);

/**
 * Check if accountNumber is taken
 * @param {string} accountNumber - The site's accessKey
 * @param {ObjectId} [excludeAccountId] - The id of the site to be excluded
 * @returns {Promise<boolean>}
 */
accountSchema.statics.isAccountNumberExist = async function (accountNumber, excludeAccountId) {
  const account = await this.findOne({ accountNumber, _id: { $ne: excludeAccountId } });
  return !!account;
};

/**
 * @typedef Site
 */

const Account = mongoose.model('Accounts', accountSchema);

module.exports = Account;
