const mongoose = require('mongoose');
const { toJSON, paginate, mongooseDelete } = require('../../models/plugins');
const { ATTACHMENT_OWNER } = require('./pettyCash.constant');

const { ObjectId } = mongoose.Schema.Types;

/**
 * Receipt files of vouchers and cash advances. Stored outside the public `/uploads` folder and
 * served only through short-lived signed URLs.
 */
const pettyCashAttachmentSchema = mongoose.Schema(
  {
    site: { type: ObjectId, ref: 'Site', required: true },
    ownerType: { type: String, enum: Object.values(ATTACHMENT_OWNER), required: true },
    ownerId: { type: ObjectId, required: true },
    fileName: { type: String, required: true, trim: true },
    mimeType: { type: String, required: true, trim: true },
    sizeBytes: { type: Number, required: true },
    storageKey: { type: String, required: true, private: true },
    uploadedBy: { type: ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

pettyCashAttachmentSchema.index({ site: 1, ownerType: 1, ownerId: 1 });
pettyCashAttachmentSchema.plugin(toJSON);
pettyCashAttachmentSchema.plugin(mongooseDelete, { deletedAt: true });

pettyCashAttachmentSchema.pre('find', function () {
  this.where({ deleted: false });
});

pettyCashAttachmentSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

/**
 * Cash advance restrictions of a user (per site, so across all funds): a manual block, and an override
 * that lets a user with an overdue advance request again until a date.
 */
const pettyCashUserRestrictionSchema = mongoose.Schema(
  {
    site: { type: ObjectId, ref: 'Site', required: true },
    user: { type: ObjectId, ref: 'User', required: true },
    isBlocked: { type: Boolean, default: false },
    blockReason: { type: String, trim: true, default: null, maxlength: 255 },
    blockedBy: { type: ObjectId, ref: 'User', default: null },
    blockedAt: { type: Date, default: null },
    overdueOverrideUntil: { type: Date, default: null },
    overrideReason: { type: String, trim: true, default: null, maxlength: 255 },
    overrideBy: { type: ObjectId, ref: 'User', default: null },
    overrideAt: { type: Date, default: null },
  },
  { timestamps: true }
);

pettyCashUserRestrictionSchema.index({ site: 1, user: 1 }, { unique: true });
pettyCashUserRestrictionSchema.plugin(toJSON);

/** Gapless document numbers per site, type and month (written inside the transaction that uses them). */
const pettyCashSequenceSchema = mongoose.Schema(
  {
    site: { type: ObjectId, ref: 'Site', required: true },
    docType: { type: String, required: true },
    period: { type: String, required: true },
    seq: { type: Number, default: 0 },
  },
  { timestamps: true }
);

pettyCashSequenceSchema.index({ site: 1, docType: 1, period: 1 }, { unique: true });

/** Audit trail of every status change, pagu, custodian, void and override in petty cash. */
const pettyCashAuditLogSchema = mongoose.Schema(
  {
    site: { type: ObjectId, ref: 'Site', required: true },
    entityType: { type: String, required: true },
    entityId: { type: ObjectId, required: true },
    action: { type: String, required: true },
    performedBy: { type: ObjectId, ref: 'User', default: null },
    before: { type: mongoose.Schema.Types.Mixed, default: null },
    after: { type: mongoose.Schema.Types.Mixed, default: null },
    reason: { type: String, trim: true, default: null },
    ip: { type: String, default: null },
  },
  { timestamps: true }
);

pettyCashAuditLogSchema.index({ site: 1, entityType: 1, entityId: 1, createdAt: -1 });
pettyCashAuditLogSchema.index({ site: 1, createdAt: -1 });
pettyCashAuditLogSchema.plugin(toJSON);
pettyCashAuditLogSchema.plugin(paginate);

const PettyCashAttachment = mongoose.model('PettyCashAttachment', pettyCashAttachmentSchema);
const PettyCashUserRestriction = mongoose.model('PettyCashUserRestriction', pettyCashUserRestrictionSchema);
const PettyCashSequence = mongoose.model('PettyCashSequence', pettyCashSequenceSchema);
const PettyCashAuditLog = mongoose.model('PettyCashAuditLog', pettyCashAuditLogSchema);

module.exports = {
  PettyCashAttachment,
  PettyCashUserRestriction,
  PettyCashSequence,
  PettyCashAuditLog,
};
