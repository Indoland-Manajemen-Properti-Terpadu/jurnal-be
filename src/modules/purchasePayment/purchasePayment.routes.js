const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { uploadAttachments } = require('../purchase/purchase.common');
const controller = require('./purchasePayment.controller');
const validation = require('./purchasePayment.validations');

const router = express.Router();

// accounting follows the payment of its requests
const read = [auth(), menuAccess.any([MENU.PURCHASE_PAYMENT, MENU.PURCHASE_PAYMENT_REQUEST], ACCESS_METHOD.READ)];
const create = [auth(), menuAccess(MENU.PURCHASE_PAYMENT, ACCESS_METHOD.CREATE)];
const update = [auth(), menuAccess(MENU.PURCHASE_PAYMENT, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.PURCHASE_PAYMENT, ACCESS_METHOD.DELETE)];
const decide = [auth(), menuAccess(MENU.PURCHASE_APPROVAL_PV, ACCESS_METHOD.UPDATE)];

router
  .route('/')
  .post(...create, validate(validation.createPurchasePayment), controller.createPurchasePayment)
  .get(...read, validate(validation.getPurchasePayments), controller.getPurchasePayments);

router.get('/export', ...read, validate(validation.exportList), controller.exportList);

// one voucher per vendor of the payment requests (a request may hold several vendors); before `/:paymentId`
router.post(
  '/by-vendor',
  ...create,
  validate(validation.createPurchasePaymentsByVendor),
  controller.createPurchasePaymentsByVendor
);

router
  .route('/:paymentId')
  .get(...read, validate(validation.getPurchasePayment), controller.getPurchasePayment)
  .put(...update, validate(validation.updatePurchasePayment), controller.updatePurchasePayment);

router.get('/:paymentId/export', ...read, validate(validation.exportDocument), controller.exportDocument);

router.get('/:paymentId/print', ...read, validate(validation.getPurchasePayment), controller.printPurchasePayment);
router.post('/:paymentId/submit', ...update, validate(validation.getPurchasePayment), controller.submitPurchasePayment);
router.post(
  '/:paymentId/approve',
  ...decide,
  validate(validation.approvePurchasePayment),
  controller.approvePurchasePayment
);
router.post('/:paymentId/reject', ...decide, validate(validation.rejectPurchasePayment), controller.rejectPurchasePayment);
router.post('/:paymentId/issue', ...update, validate(validation.getPurchasePayment), controller.issuePurchasePayment);
// paying posts the journal: the accounting period is checked in the service
router.post('/:paymentId/pay', ...update, validate(validation.payPurchasePayment), controller.payPurchasePayment);
router.post('/:paymentId/void', ...remove, validate(validation.voidPurchasePayment), controller.voidPurchasePayment);
// proof of payment; auth and permission first, so nobody without access can write files to disk
router.post(
  '/:paymentId/attachments',
  ...update,
  uploadAttachments,
  validate(validation.uploadAttachments),
  controller.uploadAttachments
);

module.exports = router;
