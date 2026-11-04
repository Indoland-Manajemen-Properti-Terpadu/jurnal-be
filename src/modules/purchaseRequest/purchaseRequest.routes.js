const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { uploadAttachments } = require('../purchase/purchase.common');
const controller = require('./purchaseRequest.controller');
const validation = require('./purchaseRequest.validations');

const router = express.Router();

// approvers may not hold `Purchase`, but must see the PRs waiting for them
const read = [auth(), menuAccess.any([MENU.PURCHASE, MENU.PURCHASE_APPROVAL_PR], ACCESS_METHOD.READ)];
const create = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.CREATE)];
const update = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.UPDATE)];
const cancel = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.DELETE)];
const decide = [auth(), menuAccess(MENU.PURCHASE_APPROVAL_PR, ACCESS_METHOD.UPDATE)];

router
  .route('/')
  .post(...create, validate(validation.createPurchaseRequest), controller.createPurchaseRequest)
  .get(...read, validate(validation.getPurchaseRequests), controller.getPurchaseRequests);

router
  .route('/:requestId')
  .get(...read, validate(validation.getPurchaseRequest), controller.getPurchaseRequest)
  .put(...update, validate(validation.updatePurchaseRequest), controller.updatePurchaseRequest);

router.post('/:requestId/submit', ...update, validate(validation.submitPurchaseRequest), controller.submitPurchaseRequest);
router.post(
  '/:requestId/approve',
  ...decide,
  validate(validation.approvePurchaseRequest),
  controller.approvePurchaseRequest
);
router.post('/:requestId/reject', ...decide, validate(validation.rejectPurchaseRequest), controller.rejectPurchaseRequest);
router.put('/:requestId/quotations', ...update, validate(validation.setQuotations), controller.setQuotations);
router.post('/:requestId/select-quotation', ...update, validate(validation.selectQuotation), controller.selectQuotation);
router.post('/:requestId/cancel', ...cancel, validate(validation.cancelPurchaseRequest), controller.cancelPurchaseRequest);
// auth and permission first, so nobody without access can write files to disk
router.post(
  '/:requestId/attachments',
  ...update,
  uploadAttachments,
  validate(validation.uploadAttachments),
  controller.uploadAttachments
);

module.exports = router;
