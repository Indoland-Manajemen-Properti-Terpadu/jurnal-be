const mongoose = require('mongoose');
const { toJSON, autoPopulate } = require('../../models/plugins');

const journalNumberSchema = mongoose.Schema(
  {
    numberCount: {
      type: Number,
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
journalNumberSchema.plugin(toJSON);
journalNumberSchema.plugin(autoPopulate);

/**
 * @typedef JournalNumber
 */
const JournalNumber = mongoose.model('JournalNumber', journalNumberSchema);

module.exports = { JournalNumber, journalNumberSchema };
