const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { uploadAttachments } = require('../purchase/purchase.common');
const controller = require('./goodsReceipt.controller');
const validation = require('./goodsReceipt.validations');

const router = express.Router();

const read = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.READ)];
const create = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.CREATE)];
const update = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.DELETE)];

router
  .route('/')
  .post(...create, validate(validation.createGoodsReceipt), controller.createGoodsReceipt)
  .get(...read, validate(validation.getGoodsReceipts), controller.getGoodsReceipts);

router.get('/:receiptId', ...read, validate(validation.getGoodsReceipt), controller.getGoodsReceipt);
router.post('/:receiptId/void', ...remove, validate(validation.voidGoodsReceipt), controller.voidGoodsReceipt);
// auth and permission first, so nobody without access can write files to disk
router.post(
  '/:receiptId/attachments',
  ...update,
  uploadAttachments,
  validate(validation.uploadAttachments),
  controller.uploadAttachments
);

module.exports = router;
