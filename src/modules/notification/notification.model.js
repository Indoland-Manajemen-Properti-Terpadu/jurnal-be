const mongoose = require('mongoose');
const { toJSON, paginate } = require('../../models/plugins');

const RETENTION_SECONDS = 90 * 24 * 60 * 60;

const notificationSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true },
    // One notification row belongs to one recipient (`user`, exposed as `to` in the API).
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // The user who caused the approval event. Older notifications may not have a sender.
    from: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    type: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    message: { type: String, trim: true, default: '' },
    link: { type: String, trim: true, default: '' },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date },
  },
  { timestamps: true }
);

notificationSchema.plugin(toJSON);
notificationSchema.plugin(paginate);

notificationSchema.index({ user: 1, isRead: 1, createdAt: -1 });
// notifications older than 90 days are cleaned up by MongoDB itself
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: RETENTION_SECONDS });

const Notification = mongoose.model('Notification', notificationSchema);

module.exports = { Notification, notificationSchema };
