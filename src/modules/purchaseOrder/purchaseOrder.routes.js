const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { uploadAttachments } = require('../purchase/purchase.common');
const controller = require('./purchaseOrder.controller');
const validation = require('./purchaseOrder.validations');

const router = express.Router();

// orders are made by the procurement approval (no create route); receivers and cashiers open them too
const read = [
  auth(),
  menuAccess.any(
    [MENU.PURCHASE, MENU.PURCHASE_RECEIPT, MENU.PURCHASE_PAYMENT_REQUEST, MENU.PURCHASE_PAYMENT],
    ACCESS_METHOD.READ
  ),
];
const update = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.DELETE)];

router.get('/', ...read, validate(validation.getPurchaseOrders), controller.getPurchaseOrders);
router
  .route('/:orderId')
  .get(...read, validate(validation.getPurchaseOrder), controller.getPurchaseOrder)
  .put(...update, validate(validation.updatePurchaseOrder), controller.updatePurchaseOrder);

router.get('/:orderId/print', ...read, validate(validation.printPurchaseOrder), controller.printPurchaseOrder);
router.post('/:orderId/send', ...update, validate(validation.sendPurchaseOrder), controller.sendPurchaseOrder);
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
