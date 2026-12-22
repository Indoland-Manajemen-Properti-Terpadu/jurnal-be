const express = require('express');
const httpStatus = require('http-status');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { uploadAttachments } = require('../purchase/purchase.common');
const controller = require('./purchaseOrder.controller');
const validation = require('./purchaseOrder.validations');
const advanceCancellation = require('./purchaseOrder.advanceCancellation');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');

const router = express.Router();

// Receivers and cashiers can open orders too.
const read = [
  auth(),
  menuAccess.any(
    [
      MENU.PURCHASE,
      MENU.PURCHASE_APPROVAL_REORDER,
      MENU.PURCHASE_APPROVAL_PRICE,
      MENU.PURCHASE_RECEIPT,
      MENU.PURCHASE_PAYMENT_REQUEST,
      MENU.PURCHASE_PAYMENT,
    ],
    ACCESS_METHOD.READ
  ),
];
const create = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.CREATE)];
const decideReorder = [auth(), menuAccess(MENU.PURCHASE_APPROVAL_REORDER, ACCESS_METHOD.UPDATE)];
const decidePriceChange = [auth(), menuAccess(MENU.PURCHASE_APPROVAL_PRICE, ACCESS_METHOD.UPDATE)];
const update = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.DELETE)];

router.get('/', ...read, validate(validation.getPurchaseOrders), controller.getPurchaseOrders);
router.get('/export', ...read, validate(validation.exportList), controller.exportList);

router.get('/reorder-sources', ...read, validate(validation.listReorderSources), controller.listReorderSources);
router.get('/price-changes', ...read, validate(validation.getPriceChanges), controller.getPriceChanges);
router.post(
  '/price-changes/:changeId/approve',
  ...decidePriceChange,
  validate(validation.approvePriceChange),
  controller.approvePriceChange
);
router.post(
  '/price-changes/:changeId/reject',
  ...decidePriceChange,
  validate(validation.rejectPriceChange),
  controller.rejectPriceChange
);
router
  .route('/:orderId')
  .get(...read, validate(validation.getPurchaseOrder), controller.getPurchaseOrder)
  .put(...update, validate(validation.updatePurchaseOrder), controller.updatePurchaseOrder);

router.post('/:orderId/reorder/preview', ...create, validate(validation.previewReorder), controller.previewReorder);
router.post('/:orderId/reorder', ...create, validate(validation.submitReorder), controller.submitReorder);
router.post('/:orderId/reorder/approve', ...decideReorder, validate(validation.approveReorder), controller.approveReorder);
router.post('/:orderId/reorder/reject', ...decideReorder, validate(validation.rejectReorder), controller.rejectReorder);
router.post('/:orderId/price-changes', ...create, validate(validation.createPriceChange), controller.createPriceChange);
router.get('/:orderId/export', ...read, validate(validation.exportDocument), controller.exportDocument);

router.get('/:orderId/print', ...read, validate(validation.printPurchaseOrder), controller.printPurchaseOrder);
router.post('/:orderId/send', ...update, validate(validation.sendPurchaseOrder), controller.sendPurchaseOrder);
router.post('/:orderId/close', ...update, validate(validation.closePurchaseOrder), controller.closePurchaseOrder);
router.post('/:orderId/void', ...remove, validate(validation.voidPurchaseOrder), controller.voidPurchaseOrder);
router.post(
  '/:orderId/advance/cancel',
  auth(),
  menuAccess(MENU.PURCHASE_ADVANCE_CANCEL, ACCESS_METHOD.DELETE),
  validate(validation.cancelAdvancePlan),
  controller.cancelAdvancePlan
);
router.post(
  '/:orderId/advance/cancel/approve',
  auth(),
  menuAccess(MENU.PURCHASE_ADVANCE_CANCEL_APPROVAL, ACCESS_METHOD.UPDATE),
  validate(validation.approveAdvancePlan),
  controller.approveAdvancePlan
);
router.post(
  '/:orderId/advance/cancel/reject',
  auth(),
  menuAccess(MENU.PURCHASE_ADVANCE_CANCEL_APPROVAL, ACCESS_METHOD.UPDATE),
  validate(validation.rejectAdvancePlan),
  controller.rejectAdvancePlan
);
router.post(
  '/:orderId/advances/:requestId/cancel',
  auth(),
  menuAccess(MENU.PURCHASE_ADVANCE_CANCEL, ACCESS_METHOD.DELETE),
  validate(validation.cancelOrderAdvance),
  catchAsync(async (req, res) => {
    const result = await advanceCancellation.cancelOrderAdvance(
      req.params.orderId,
      req.params.requestId,
      req.body.reason,
      req.site.id,
      req.user.id
    );
    return ApiResponse.success(res, httpStatus.OK, 'DP pembelian dibatalkan', result);
  })
);
// auth and permission first, so nobody without access can write files to disk
router.post(
  '/:orderId/attachments',
  ...update,
  uploadAttachments,
  validate(validation.uploadAttachments),
  controller.uploadAttachments
);

module.exports = router;
