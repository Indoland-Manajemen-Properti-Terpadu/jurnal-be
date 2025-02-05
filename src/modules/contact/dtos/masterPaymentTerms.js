const mongoose = require('mongoose');
const { toJSON, autoPopulate } = require('../../../models/plugins');

const masterPaymentTermsSchema = mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    isCustom: {
      type: Boolean,
      required: true,
      default: false,
    },
    isCOD: {
      type: Boolean,
      required: true,
      default: false,
    },
    daysCount: {
      type: Number,
      required: true,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
masterPaymentTermsSchema.plugin(toJSON);
masterPaymentTermsSchema.plugin(autoPopulate);

/**
 * @typedef MasterPaymentTerms
 */
const MasterPaymentTerms = mongoose.model('MasterPaymentTerms', masterPaymentTermsSchema);

module.exports = { MasterPaymentTerms, masterPaymentTermsSchema };
