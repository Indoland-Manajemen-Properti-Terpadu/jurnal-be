const mongoose = require('mongoose');
const { toJSON, autoPopulate } = require('../../../models/plugins');

const masterBankSchema = mongoose.Schema(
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
masterBankSchema.plugin(toJSON);
masterBankSchema.plugin(autoPopulate);

/**
 * @typedef MasterBank
 */
const MasterBank = mongoose.model('MasterBank', masterBankSchema);

module.exports = { MasterBank, masterBankSchema };
