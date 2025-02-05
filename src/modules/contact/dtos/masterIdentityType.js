const mongoose = require('mongoose');
const { toJSON, autoPopulate } = require('../../../models/plugins');

const masterIdentityTypeSchema = mongoose.Schema(
  {
    type: {
      type: String,
      required: true,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
masterIdentityTypeSchema.plugin(toJSON);
masterIdentityTypeSchema.plugin(autoPopulate);

/**
 * @typedef MasterIdentityType
 */
const MasterIdentityType = mongoose.model('MasterIdentityType', masterIdentityTypeSchema);

module.exports = { MasterIdentityType, masterIdentityTypeSchema };
