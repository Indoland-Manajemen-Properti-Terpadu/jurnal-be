const mongoose = require('mongoose');
const { toJSON, autoPopulate } = require('../../models/plugins');

const mediasSchema = mongoose.Schema(
  {
    filePath: {
      type: String,
      required: true,
      trim: true,
    },
    fileName: {
      type: String,
      required: true,
      trim: true,
    },
    mimeType: {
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
mediasSchema.plugin(toJSON);
mediasSchema.plugin(autoPopulate);

/**
 * @typedef Medias
 */
const Medias = mongoose.model('Medias', mediasSchema);

module.exports = { Medias, mediasSchema };
