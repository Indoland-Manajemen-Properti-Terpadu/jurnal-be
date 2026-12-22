const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { uploadAttachments } = require('../purchase/purchase.common');
const controller = require('./goodsReceipt.controller');
const validation = require('./goodsReceipt.validations');

const router = express.Router();

/** A BAPP is recorded with its signed file as multipart: `items` then arrives as a JSON string. */
const parseMultipart = (req, _, next) => {
  if (typeof req.body.items === 'string') {
    try {
      req.body.items = JSON.parse(req.body.items);
    } catch (e) {
      // let Joi validation report the format error
    }
  }
  next();
};

// accounting opens receipts to bill them, BAPP approvers to decide
const read = [
  auth(),
  menuAccess.any([MENU.PURCHASE_RECEIPT, MENU.PURCHASE, MENU.PURCHASE_APPROVAL_BAPP], ACCESS_METHOD.READ),
];
const create = [auth(), menuAccess(MENU.PURCHASE_RECEIPT, ACCESS_METHOD.CREATE)];
const update = [auth(), menuAccess(MENU.PURCHASE_RECEIPT, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.PURCHASE_RECEIPT, ACCESS_METHOD.DELETE)];
const decide = [auth(), menuAccess(MENU.PURCHASE_APPROVAL_BAPP, ACCESS_METHOD.UPDATE)];

router
  .route('/')
  // auth and permission first, so nobody without access can write files to disk
  .post(...create, uploadAttachments, parseMultipart, validate(validation.createGoodsReceipt), controller.createGoodsReceipt)
  .get(...read, validate(validation.getGoodsReceipts), controller.getGoodsReceipts);

router.get('/export', ...read, validate(validation.exportList), controller.exportList);

router.get('/:receiptId', ...read, validate(validation.getGoodsReceipt), controller.getGoodsReceipt);
router.get('/:receiptId/export', ...read, validate(validation.exportDocument), controller.exportDocument);

router.get('/:receiptId/print', ...read, validate(validation.getGoodsReceipt), controller.printGoodsReceipt);
// log of the actions (catat, ajukan, setuju, tolak, batal) with role, step, time and note
router.get('/:receiptId/activity', ...read, validate(validation.getGoodsReceipt), controller.getGoodsReceiptActivity);
router.post('/:receiptId/approve', ...decide, validate(validation.approveGoodsReceipt), controller.approveGoodsReceipt);
router.post('/:receiptId/reject', ...decide, validate(validation.rejectGoodsReceipt), controller.rejectGoodsReceipt);
router.post('/:receiptId/resubmit', ...update, validate(validation.resubmitGoodsReceipt), controller.resubmitGoodsReceipt);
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
