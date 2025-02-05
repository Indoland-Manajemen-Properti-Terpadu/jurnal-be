const mongoose = require('mongoose');
const { toJSON, autoPopulate } = require('../../../models/plugins');

const addressesSchema = mongoose.Schema(
  {
    fullAddress: {
      type: String,
      required: true,
      trim: true,
    },
    number: {
      type: String,
      trim: true,
      default: null,
    },
    rt: {
      type: String,
      trim: true,
      default: null,
    },
    rw: {
      type: String,
      trim: true,
      default: null,
    },
    postalCode: {
      type: String,
      trim: true,
      default: null,
    },
    subdistrict: {
      type: String,
      trim: true,
      default: null,
    },
    district: {
      type: String,
      trim: true,
      default: null,
    },
    city: {
      type: String,
      trim: true,
      default: null,
    },
    province: {
      type: String,
      trim: true,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
addressesSchema.plugin(toJSON);
addressesSchema.plugin(autoPopulate);

/**
 * @typedef Addresses
 */
const Addresses = mongoose.model('Addresses', addressesSchema);

module.exports = { Addresses, addressesSchema };
