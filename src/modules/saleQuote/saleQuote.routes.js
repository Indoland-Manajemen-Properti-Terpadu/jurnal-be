const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { uploadAttachments } = require('../purchase/purchase.common');
const controller = require('./saleQuote.controller');
const validation = require('./saleQuote.validations');
const service = require('./saleQuote.service');
const { exportList } = require('../sale/saleList.export.controller');

const { exportDocument } = require('../sale/saleDocument.export.controller');

const router = express.Router();

const read = [auth(), menuAccess(MENU.SALES_QUOTE, ACCESS_METHOD.READ)];
const create = [auth(), menuAccess(MENU.SALES_QUOTE, ACCESS_METHOD.CREATE)];
const update = [auth(), menuAccess(MENU.SALES_QUOTE, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.SALES_QUOTE, ACCESS_METHOD.DELETE)];

router.get('/export/:format', ...read, validate(validation.getSaleQuotes), exportList('quotes', service.getSaleQuotes));

router
  .route('/')
  .post(...create, validate(validation.createSaleQuote), controller.createSaleQuote)
  .get(...read, validate(validation.getSaleQuotes), controller.getSaleQuotes);

router
  .route('/:quoteId')
  .get(...read, validate(validation.getSaleQuote), controller.getSaleQuote)
  .put(...update, validate(validation.updateSaleQuote), controller.updateSaleQuote)
  .delete(...remove, validate(validation.deleteSaleQuote), controller.deleteSaleQuote);

router.get('/:quoteId/print', ...read, validate(validation.getSaleQuote), controller.printSaleQuote);
router.get(
  '/:quoteId/export/:format',
  ...read,
  exportDocument('quote', (id, req) => service.getSaleQuoteDetail(id, req.site.id), 'quoteId')
);
router.post('/:quoteId/send', ...update, validate(validation.sendSaleQuote), controller.sendSaleQuote);
router.post('/:quoteId/resend', ...update, validate(validation.resendSaleQuote), controller.resendSaleQuote);
router.post('/:quoteId/revise', ...update, validate(validation.reviseSaleQuote), controller.reviseSaleQuote);
router.post('/:quoteId/duplicate', ...create, validate(validation.duplicateSaleQuote), controller.duplicateSaleQuote);
router.post('/:quoteId/accept', ...update, validate(validation.acceptSaleQuote), controller.acceptSaleQuote);
router.post('/:quoteId/reject', ...update, validate(validation.rejectSaleQuote), controller.rejectSaleQuote);
router.post('/:quoteId/void', ...remove, validate(validation.voidSaleQuote), controller.voidSaleQuote);
// auth and permission first, so nobody without access can write files to disk
router.post(
  '/:quoteId/attachments',
  ...update,
  uploadAttachments,
  validate(validation.uploadAttachments),
  controller.uploadAttachments
);

module.exports = router;
