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
      enum: ['CREATE', 'DELETE', 'IMPORT', 'VOID', 'REVERSE'],
      required: true,
      trim: true,
    },
    performedBy: {
      type: mongoose.Schema.Types.Mixed,
      refPath: 'performedByModel',
      default: null,
    },
    performedByModel: {
      type: String,
      default: 'User',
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
