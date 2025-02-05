const mongoose = require('mongoose');
const { toJSON, autoPopulate } = require('../../../models/plugins');

const masterContactTypeSchema = mongoose.Schema(
  {
    name: {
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
masterContactTypeSchema.plugin(toJSON);
masterContactTypeSchema.plugin(autoPopulate);

/**
 * @typedef MasterContactType
 */
const MasterContactType = mongoose.model('MasterContactType', masterContactTypeSchema);

module.exports = { MasterContactType, masterContactTypeSchema };
