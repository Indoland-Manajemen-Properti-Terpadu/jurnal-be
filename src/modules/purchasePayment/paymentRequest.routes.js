const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { uploadAttachments } = require('../purchase/purchase.common');
const controller = require('./paymentRequest.controller');
const validation = require('./paymentRequest.validations');

const router = express.Router();

// approvers decide, the cashier pays the approved ones
const read = [
  auth(),
  menuAccess.any([MENU.PURCHASE_PAYMENT_REQUEST, MENU.PURCHASE_APPROVAL_PAY, MENU.PURCHASE_PAYMENT], ACCESS_METHOD.READ),
];
const create = [auth(), menuAccess(MENU.PURCHASE_PAYMENT_REQUEST, ACCESS_METHOD.CREATE)];
const update = [auth(), menuAccess(MENU.PURCHASE_PAYMENT_REQUEST, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.PURCHASE_PAYMENT_REQUEST, ACCESS_METHOD.DELETE)];
// the service checks the role of the level the request waits for (Settings > Alur Persetujuan)
const decide = [auth(), menuAccess(MENU.PURCHASE_APPROVAL_PAY, ACCESS_METHOD.UPDATE)];

router
  .route('/')
  .post(...create, validate(validation.createPaymentRequest), controller.createPaymentRequest)
  .get(...read, validate(validation.getPaymentRequests), controller.getPaymentRequests);

router
  .route('/:requestId')
  .get(...read, validate(validation.getPaymentRequest), controller.getPaymentRequest)
  .put(...update, validate(validation.updatePaymentRequest), controller.updatePaymentRequest);

// log of the actions (buat, ajukan, setuju, tolak, batal) with role, step, time and note
router.get('/:requestId/activity', ...read, validate(validation.getPaymentRequest), controller.getPaymentRequestActivity);
router.post('/:requestId/submit', ...update, validate(validation.submitPaymentRequest), controller.submitPaymentRequest);
router.post('/:requestId/approve', ...decide, validate(validation.approvePaymentRequest), controller.approvePaymentRequest);
router.post('/:requestId/reject', ...decide, validate(validation.rejectPaymentRequest), controller.rejectPaymentRequest);
router.post('/:requestId/cancel', ...remove, validate(validation.cancelPaymentRequest), controller.cancelPaymentRequest);
// auth and permission first, so nobody without access can write files to disk
router.post(
  '/:requestId/attachments',
  ...update,
  uploadAttachments,
  validate(validation.uploadAttachments),
  controller.uploadAttachments
);

module.exports = router;
