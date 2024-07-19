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
