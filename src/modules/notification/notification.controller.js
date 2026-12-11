const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const notificationService = require('./notification.service');
const { submitSampleForApproval } = require('./approvalNotify.devTest');

module.exports.getNotifications = catchAsync(async (req, res) => {
  const result = await notificationService.getNotifications(req.user.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get notifications success', result);
});

module.exports.getUnreadCount = catchAsync(async (req, res) => {
  const count = await notificationService.getUnreadCount(req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get unread count success', { count });
});

module.exports.markAsRead = catchAsync(async (req, res) => {
  const notification = await notificationService.markAsRead(req.user.id, req.params.notificationId);
  return ApiResponse.success(res, httpStatus.OK, 'Notification marked as read', notification);
});

module.exports.markAllAsRead = catchAsync(async (req, res) => {
  await notificationService.markAllAsRead(req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'All notifications marked as read');
});

const TEST_SAMPLES = {
  info: { type: 'test', title: 'Notifikasi uji', link: '/dashboard' },
};

/** Development only: send a sample notification to the caller so the bell can be tried. */
module.exports.sendTest = catchAsync(async (req, res) => {
  if (req.body.kind === 'approval') {
    // a real stock transfer submitted to approval: the plugin notifies the approvers
    const transfer = await submitSampleForApproval(req.user);
    return ApiResponse.success(res, httpStatus.CREATED, 'Sample approval submitted', { id: transfer.id });
  }
  const sample = TEST_SAMPLES.info;
  const notification = await notificationService.sendNotification({
    site: req.site.id,
    user: req.user.id,
    from: req.user.id,
    ...sample,
    message: `Dikirim pukul ${new Date().toLocaleTimeString('id-ID')}`,
  });
  return ApiResponse.success(res, httpStatus.CREATED, 'Test notification sent', notification);
});
