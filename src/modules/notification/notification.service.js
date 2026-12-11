const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { Notification } = require('./notification.model');
const { EVENTS, emitToUser } = require('./notification.socket');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { notificationView } = require('./notification.view');

/**
 * Number of unread notifications of a user (always counted from the database).
 * @param {string} userId
 * @returns {Promise<number>}
 */
const getUnreadCount = (userId) => Notification.countDocuments({ user: userId, isRead: false });

const pushUnreadCount = async (userId) =>
  emitToUser(String(userId), EVENTS.UNREAD_COUNT, { count: await getUnreadCount(userId) });

/**
 * Create a notification and push it to the user's open tabs. Never throws: a failed
 * notification must not fail the request that triggered it.
 * @param {Object} payload - { site, user (recipient), from?, type, title, message?, link? }
 * @returns {Promise<Object|null>} a per-recipient notification view
 */
const sendNotification = async (payload) => {
  try {
    const notification = await Notification.create(payload);
    if (notification.from) await notification.populate({ path: 'from', select: 'name' });
    emitToUser(String(payload.user), EVENTS.NEW, {
      notification: notificationView(notification),
      unreadCount: await getUnreadCount(payload.user),
    });
    return notificationView(notification);
  } catch (error) {
    logger.error(`sendNotification failed: ${error.message}`);
    return null;
  }
};

/**
 * List notifications of a user, newest first, with cursor pagination.
 * @param {string} userId
 * @param {{limit?: number, cursor?: string}} options - cursor is the id of the last item received
 * @returns {Promise<{results: Notification[], nextCursor: string|null, unreadCount: number}>}
 */
const getNotifications = async (userId, { limit = 20, cursor } = {}) => {
  const filter = { user: userId };
  if (cursor) filter._id = { $lt: new mongoose.Types.ObjectId(cursor) };
  const rows = await Notification.find(filter)
    .populate({ path: 'from', select: 'name' })
    .sort({ _id: -1 })
    .limit(limit + 1);
  const hasMore = rows.length > limit;
  const results = hasMore ? rows.slice(0, limit) : rows;
  return {
    results: results.map(notificationView),
    nextCursor: hasMore ? String(results[results.length - 1].id) : null,
    unreadCount: await getUnreadCount(userId),
  };
};

const markAsRead = async (userId, id) => {
  const notification = await Notification.findOneAndUpdate(
    { _id: id, user: userId },
    { isRead: true, readAt: new Date() },
    { new: true }
  );
  if (!notification) throw new ApiError(httpStatus.NOT_FOUND, 'Notification not found');
  await pushUnreadCount(userId);
  await notification.populate({ path: 'from', select: 'name' });
  return notificationView(notification);
};

const markAllAsRead = async (userId) => {
  await Notification.updateMany({ user: userId, isRead: false }, { isRead: true, readAt: new Date() });
  await pushUnreadCount(userId);
};

module.exports = {
  sendNotification,
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  notificationView,
};
