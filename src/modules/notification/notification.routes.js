const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const notificationController = require('./notification.controller');
const notificationValidation = require('./notification.validations');

const router = express.Router();

// Every user only reaches their own notifications (queries are scoped to req.user), so login is enough.
router.get('/', auth(), validate(notificationValidation.getNotifications), notificationController.getNotifications);
router.get('/unread-count', auth(), notificationController.getUnreadCount);
router.patch('/read-all', auth(), notificationController.markAllAsRead);
router.patch(
  '/:notificationId/read',
  auth(),
  validate(notificationValidation.notificationId),
  notificationController.markAsRead
);

// sample event for trying the bell; not mounted in production
if (process.env.NODE_ENV !== 'production')
  router.post('/test', auth(), validate(notificationValidation.sendTest), notificationController.sendTest);

module.exports = router;
