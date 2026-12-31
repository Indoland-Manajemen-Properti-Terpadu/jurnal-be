const mongoose = require('mongoose');
const { EXPORT_STATUS, KEEP_SECONDS } = require('./agingReport.export.constant');

/** An aging export made in the background. The file lives here, so MongoDB removes both together after a day. */
const agingExportSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    kind: { type: String, enum: ['receivable', 'payable'], required: true },
    format: { type: String, enum: ['pdf', 'xlsx', 'csv'], required: true },
    asOf: { type: String, required: true },
    tagIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tag' }],
    untagged: { type: Boolean, default: false },
    status: { type: String, enum: Object.values(EXPORT_STATUS), default: EXPORT_STATUS.PROCESSING },
    message: { type: String, default: '' },
    fileName: { type: String, default: '' },
    content: { type: Buffer, select: false },
  },
  { timestamps: true }
);

agingExportSchema.index({ createdAt: 1 }, { expireAfterSeconds: KEEP_SECONDS });

const AgingExport = mongoose.model('AgingExport', agingExportSchema);

module.exports = { AgingExport };
