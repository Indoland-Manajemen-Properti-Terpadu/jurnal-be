const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate } = require('./plugins');

const generalLedgerAccountSchema = mongoose.Schema(
  {
    account: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      autopopulate: true,
    },
    debit: {
      type: Number,
      trim: true,
    },
    credit: {
      type: Number,
      trim: true,
    },
    desc: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
generalLedgerAccountSchema.plugin(toJSON);
generalLedgerAccountSchema.plugin(paginate);
generalLedgerAccountSchema.plugin(autoPopulate);

/**
 * @typedef GeneralLedgerAccount
 */

const GeneralLedgerAccount = mongoose.model('GeneralLedgerAccount', generalLedgerAccountSchema);

module.exports = { GeneralLedgerAccount, generalLedgerAccountSchema };
