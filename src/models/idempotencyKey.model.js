const mongoose = require('mongoose');

const IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60;

/**
 * Responses of requests sent with an `Idempotency-Key` header, replayed when the same key is sent again
 * within 24 hours (see `middlewares/idempotency.js`).
 */
const idempotencyKeySchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', default: null },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    key: { type: String, required: true, trim: true },
    requestHash: { type: String, required: true },
    status: { type: String, enum: ['IN_PROGRESS', 'COMPLETED'], default: 'IN_PROGRESS' },
    statusCode: { type: Number, default: null },
    responseBody: { type: mongoose.Schema.Types.Mixed, default: null },
    expireAt: { type: Date, default: () => new Date(Date.now() + IDEMPOTENCY_TTL_SECONDS * 1000) },
  },
  { timestamps: true }
);

idempotencyKeySchema.index({ site: 1, user: 1, key: 1 }, { unique: true });
idempotencyKeySchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

const IdempotencyKey = mongoose.model('IdempotencyKey', idempotencyKeySchema);

module.exports = { IdempotencyKey };
