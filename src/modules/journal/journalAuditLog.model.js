const mongoose = require('mongoose');
const { toJSON, paginate } = require('../../models/plugins');

const journalAuditLogSchema = mongoose.Schema(
  {
    journal: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransaction',
      default: null,
    },
    action: {
      type: String,
      enum: ['CREATE', 'DELETE', 'IMPORT'],
      required: true,
      trim: true,
    },
    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    site: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Site',
      required: true,
    },
    snapshot: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    meta: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

journalAuditLogSchema.plugin(toJSON);
journalAuditLogSchema.plugin(paginate);

/**
 * @typedef JournalAuditLog
 */
const JournalAuditLog = mongoose.model('JournalAuditLog', journalAuditLogSchema);

module.exports = { JournalAuditLog };
