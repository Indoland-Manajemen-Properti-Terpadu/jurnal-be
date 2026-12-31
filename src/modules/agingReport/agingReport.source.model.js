const mongoose = require('mongoose');

/**
 * A saved copy of the rows agingReport.source holds in memory, so a restart does not read everything again.
 * It can be deleted at any time: the next report makes a new one.
 */
const agingSourceSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true },
    kind: { type: String, enum: ['receivable', 'payable'], required: true },
    // changes with the fields that are read; a copy of another shape is not used
    shape: { type: String, required: true },
    content: { type: Buffer, required: true },
  },
  { timestamps: true }
);

agingSourceSchema.index({ site: 1, kind: 1 }, { unique: true });

const AgingSource = mongoose.model('AgingSource', agingSourceSchema);

module.exports = { AgingSource };
