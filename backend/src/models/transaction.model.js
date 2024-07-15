const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate } = require('./plugins');

const transactionSchema = mongoose.Schema(
  {
    // id: {
    //   type: Number,
    //   required: true,
    //   trim: true,
    // },
    products: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      autopopulate: true,
    }],
    // transactionDetail: {
    //   type: mongoose.Schema.Types.ObjectId,
    //   ref: 'TransactionDetail',
    //   autopopulate: true,
    // },
    orderId: {
      type: String,
      required: true,
      trim: true,
    },
    // month: {
    //   type: String,
    //   trim: true,
    // },
    // year: {
    //   type: String,
    //   trim: true,
    // },
    // siteId: {
    //   type: String,
    //   type: mongoose.Schema.Types.ObjectId,
    //   ref: 'Site',
    //   autopopulate: true,
    // },
    // transactionType: {
    //   type: String,
    //   required: true,
    //   trim: true,
    // },
    // noInvoice: {
    //   type: String,
    //   required: true,
    //   trim: true,
    // },
    // desc: {
    //   type: String,
    //   required: true,
    //   trim: true,
    // },
    // unitId: {
    //   type: String,
    //   required: true,
    //   trim: true,
    // },
    // transactionStatus: {
    //   type: String,
    //   required: true,
    //   default: 'Unpaid',
    //   trim: true,
    // },
    // isSplited: {
    //   type: Boolean,
    //   required: true,
    //   default: false,
    //   trim: true,
    // },
    // outstanding: [
    //   {
    //     type: mongoose.Schema.Types.ObjectId,
    //     ref: 'Transaction',
    //     autopopulate: true,
    //   },
    // ],
    // amount: {
    //   type: Number,
    //   required: true,
    //   trim: true,
    // },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
transactionSchema.plugin(toJSON);
transactionSchema.plugin(paginate);
transactionSchema.plugin(autoPopulate);

/**
 * @typedef Transaction
 */

const Transaction = mongoose.model('Transaction', transactionSchema);

module.exports = { Transaction, transactionSchema };
