const mongoose = require('mongoose');
const { toJSON, autoPopulate } = require('../../models/plugins');

const configSchema = mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    value: {
      type: String,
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
configSchema.plugin(toJSON);
configSchema.plugin(autoPopulate);

/**
 * @typedef Config
 */
const Config = mongoose.model('Config', configSchema);

module.exports = { Config, configSchema };
