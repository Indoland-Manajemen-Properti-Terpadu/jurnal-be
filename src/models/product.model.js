const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate } = require('./plugins');

const productSchema = mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    isUtility: {
      type: Boolean,
      trim: true,
    },
    isLocked: {
      type: Boolean,
      trim: true,
    },
    isElectric: {
      type: Boolean,
      trim: true,
    },
    isWater: {
      type: Boolean,
      trim: true,
    },
    isIPL: {
      type: Boolean,
      trim: true,
    },
    isOther: {
      type: Boolean,
      trim: true,
    },
    price: {
      type: Number,
      required: true,
      trim: true,
    },
    account: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      autopopulate: true,
    },
    site: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Site',
      autopopulate: true,
    },
    ppj: {
      type: Number,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
productSchema.plugin(toJSON);
productSchema.plugin(paginate);
productSchema.plugin(autoPopulate);

/**
 * @typedef Product
 */

const Product = mongoose.model('Product', productSchema);

module.exports = { Product, productSchema };
