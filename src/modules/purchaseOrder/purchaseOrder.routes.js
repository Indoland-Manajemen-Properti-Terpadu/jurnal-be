const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { uploadAttachments } = require('../purchase/purchase.common');
const controller = require('./purchaseOrder.controller');
const validation = require('./purchaseOrder.validations');

const router = express.Router();

// approvers may not hold `Purchase`, but must see the POs waiting for them
const read = [
  auth(),
  menuAccess.any([MENU.PURCHASE, MENU.PURCHASE_APPROVAL_PO, MENU.PURCHASE_APPROVAL_HIGH], ACCESS_METHOD.READ),
];
const create = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.CREATE)];
const update = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.DELETE)];
// the service checks the permission of the level the PO waits for
const decide = [auth(), menuAccess.any([MENU.PURCHASE_APPROVAL_PO, MENU.PURCHASE_APPROVAL_HIGH], ACCESS_METHOD.UPDATE)];

router
  .route('/')
  .post(...create, validate(validation.createPurchaseOrder), controller.createPurchaseOrder)
  .get(...read, validate(validation.getPurchaseOrders), controller.getPurchaseOrders);

router
  .route('/:orderId')
  .get(...read, validate(validation.getPurchaseOrder), controller.getPurchaseOrder)
  .put(...update, validate(validation.updatePurchaseOrder), controller.updatePurchaseOrder);

router.get('/:orderId/print', ...read, validate(validation.getPurchaseOrder), controller.printPurchaseOrder);
router.post('/:orderId/submit', ...update, validate(validation.submitPurchaseOrder), controller.submitPurchaseOrder);
router.post('/:orderId/approve', ...decide, validate(validation.approvePurchaseOrder), controller.approvePurchaseOrder);
router.post('/:orderId/reject', ...decide, validate(validation.rejectPurchaseOrder), controller.rejectPurchaseOrder);
router.post('/:orderId/close', ...update, validate(validation.closePurchaseOrder), controller.closePurchaseOrder);
router.post('/:orderId/void', ...remove, validate(validation.voidPurchaseOrder), controller.voidPurchaseOrder);
// auth and permission first, so nobody without access can write files to disk
router.post(
  '/:orderId/attachments',
  ...update,
  uploadAttachments,
  validate(validation.uploadAttachments),
  controller.uploadAttachments
);

module.exports = router;
