const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { uploadAttachments } = require('../purchase/purchase.common');
const controller = require('./purchaseReturn.controller');
const validation = require('./purchaseReturn.validations');

const router = express.Router();

const read = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.READ)];
const create = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.CREATE)];
const update = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.DELETE)];

router
  .route('/')
  .post(...create, validate(validation.createPurchaseReturn), controller.createPurchaseReturn)
  .get(...read, validate(validation.getPurchaseReturns), controller.getPurchaseReturns);

router
  .route('/:returnId')
  .get(...read, validate(validation.getPurchaseReturn), controller.getPurchaseReturn)
  .put(...update, validate(validation.updatePurchaseReturn), controller.updatePurchaseReturn);

// posting makes the journal: the accounting period is checked in the service
router.post('/:returnId/post', ...update, validate(validation.postPurchaseReturn), controller.postPurchaseReturn);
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
