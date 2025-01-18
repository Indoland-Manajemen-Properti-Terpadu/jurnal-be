const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate } = require('./plugins');

const generalLedgerSchema = mongoose.Schema(
  {
    noTransaction: {
      type: String,
      trim: true,
    },
    transactionDate: {
      type: String,
      required: true,
      trim: true,
    },
    tags: [
      {
        type: String,
        trim: true,
      },
    ],
    generalLedgerAccount: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'GeneralLedgerAccount',
        autopopulate: true,
      },
    ],
    memo: {
      type: String,
      trim: true,
    },
    attachment: {
      type: String,
      trim: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      autopopulate: true,
    },
    totalDebit: {
      type: Number,
      required: true,
      trim: true,
    },
    totalCredit: {
      type: Number,
      required: true,
      trim: true,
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

// add plugin that converts mongoose to json
generalLedgerSchema.plugin(toJSON);
generalLedgerSchema.plugin(paginate);
generalLedgerSchema.plugin(autoPopulate);

/**
 * Check if noTransaction is taken
 * @param {string} noTransaction
 * @returns {Promise<boolean>}
 */
generalLedgerSchema.statics.isNoTransactionExist = async function (noTransaction) {
  const gl = await this.findOne({ noTransaction: "Journal Entry #"+ noTransaction });
  console.log(gl)
  return !!gl;
};

/**
 * @typedef GeneralLedger
 */

const GeneralLedger = mongoose.model('GeneralLedger', generalLedgerSchema);

module.exports = { GeneralLedger, generalLedgerSchema };
