const mongoose = require('mongoose');
const { toJSON, autoPopulate } = require('../../../models/plugins');

const contactBankSchema = mongoose.Schema(
  {
    bank: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MasterBank',
      required: true,
      autopopulate: true,
    },
    branch: {
      type: String,
      required: true,
      trim: true,
    },
    accountNumber: {
      type: String,
      required: true,
      trim: true,
    },
    accountName: {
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
contactBankSchema.plugin(toJSON);
contactBankSchema.plugin(autoPopulate);

/**
 * @typedef ContactBank
 */
const ContactBank = mongoose.model('ContactBank', contactBankSchema);

module.exports = { ContactBank, contactBankSchema };
