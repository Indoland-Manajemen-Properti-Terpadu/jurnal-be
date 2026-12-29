const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { uploadAttachments } = require('../purchase/purchase.common');
const controller = require('./purchaseReturn.controller');
const validation = require('./purchaseReturn.validations');

const router = express.Router();

// accounting and the cashier see returns (their credit settles bills)
const read = [auth(), menuAccess.any([MENU.PURCHASE_RETURN, MENU.PURCHASE, MENU.PURCHASE_PAYMENT], ACCESS_METHOD.READ)];
const create = [auth(), menuAccess(MENU.PURCHASE_RETURN, ACCESS_METHOD.CREATE)];
const update = [auth(), menuAccess(MENU.PURCHASE_RETURN, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.PURCHASE_RETURN, ACCESS_METHOD.DELETE)];

router
  .route('/')
  .post(...create, validate(validation.createPurchaseReturn), controller.createPurchaseReturn)
  .get(...read, validate(validation.getPurchaseReturns), controller.getPurchaseReturns);

router.get('/export', ...read, validate(validation.exportReturnsList), controller.exportReturnsList);
router.post('/preview', ...create, validate(validation.previewPurchaseReturn), controller.previewPurchaseReturn);
router.get('/:returnId/export', ...read, validate(validation.exportReturnDetail), controller.exportReturnDetail);

router
  .route('/:returnId')
  .get(...read, validate(validation.getPurchaseReturn), controller.getPurchaseReturn)
  .put(...update, validate(validation.updatePurchaseReturn), controller.updatePurchaseReturn);

// posting makes the journal: the accounting period is checked in the service
router.post('/:returnId/post', ...update, validate(validation.postPurchaseReturn), controller.postPurchaseReturn);
// the refund posts a journal: the accounting period is checked in the service
router.post('/:returnId/refund', ...update, validate(validation.refundPurchaseReturn), controller.refundPurchaseReturn);
router.post('/:returnId/void', ...remove, validate(validation.voidPurchaseReturn), controller.voidPurchaseReturn);
// auth and permission first, so nobody without access can write files to disk
router.post(
  '/:returnId/attachments',
  ...update,
  uploadAttachments,
  validate(validation.uploadAttachments),
  controller.uploadAttachments
);

module.exports = router;
