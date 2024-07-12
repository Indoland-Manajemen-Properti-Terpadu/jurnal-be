const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate } = require('./plugins');

const transactionDetailSchema = mongoose.Schema(
  {
    products: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Product',
        autopopulate: true,
      },
    ],
    total: {
      type: Number,
      trim: true,
    },

  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
transactionDetailSchema.plugin(toJSON);
transactionDetailSchema.plugin(paginate);
transactionDetailSchema.plugin(autoPopulate);

/**
 * @typedef Transaction
 */

const TransactionDetail = mongoose.model('TransactionDetail', transactionDetailSchema);

module.exports = { TransactionDetail, transactionDetailSchema };
