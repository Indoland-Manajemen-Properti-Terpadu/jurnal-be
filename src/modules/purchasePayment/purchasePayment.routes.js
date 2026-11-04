const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { uploadAttachments } = require('../purchase/purchase.common');
const controller = require('./purchasePayment.controller');
const validation = require('./purchasePayment.validations');

const router = express.Router();

// approvers may not hold `Pembayaran Pembelian`, but must see the vouchers waiting for them
const read = [
  auth(),
  menuAccess.any([MENU.PURCHASE_PAYMENT, MENU.PURCHASE_APPROVAL_PAY, MENU.PURCHASE_APPROVAL_HIGH], ACCESS_METHOD.READ),
];
const create = [auth(), menuAccess(MENU.PURCHASE_PAYMENT, ACCESS_METHOD.CREATE)];
const update = [auth(), menuAccess(MENU.PURCHASE_PAYMENT, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.PURCHASE_PAYMENT, ACCESS_METHOD.DELETE)];
// the service checks the permission of the level the voucher waits for
const decide = [auth(), menuAccess.any([MENU.PURCHASE_APPROVAL_PAY, MENU.PURCHASE_APPROVAL_HIGH], ACCESS_METHOD.UPDATE)];

router
  .route('/')
  .post(...create, validate(validation.createPurchasePayment), controller.createPurchasePayment)
  .get(...read, validate(validation.getPurchasePayments), controller.getPurchasePayments);

router
  .route('/:paymentId')
  .get(...read, validate(validation.getPurchasePayment), controller.getPurchasePayment)
  .put(...update, validate(validation.updatePurchasePayment), controller.updatePurchasePayment);

router.get('/:paymentId/print', ...read, validate(validation.getPurchasePayment), controller.printPurchasePayment);
router.post('/:paymentId/submit', ...update, validate(validation.submitPurchasePayment), controller.submitPurchasePayment);
router.post(
  '/:paymentId/approve',
  ...decide,
  validate(validation.approvePurchasePayment),
  controller.approvePurchasePayment
);
router.post('/:paymentId/reject', ...decide, validate(validation.rejectPurchasePayment), controller.rejectPurchasePayment);
// paying posts the journal: the accounting period is checked in the service
router.post('/:paymentId/pay', ...update, validate(validation.payPurchasePayment), controller.payPurchasePayment);
router.post('/:paymentId/void', ...remove, validate(validation.voidPurchasePayment), controller.voidPurchasePayment);
// auth and permission first, so nobody without access can write files to disk
router.post(
  '/:paymentId/attachments',
  ...update,
  uploadAttachments,
  validate(validation.uploadAttachments),
  controller.uploadAttachments
);

module.exports = router;
