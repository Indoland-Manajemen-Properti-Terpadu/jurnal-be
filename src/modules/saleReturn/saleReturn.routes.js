const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./saleReturn.controller');
const validation = require('./saleReturn.validations');
const service = require('./saleReturn.service');
const { exportDocument } = require('../sale/saleDocument.export.controller');
const followupExport = require('../sale/saleFollowup.export.controller');

const router = express.Router();

const read = [auth(), menuAccess(MENU.SALES_RETURN, ACCESS_METHOD.READ)];
const create = [auth(), menuAccess(MENU.SALES_RETURN, ACCESS_METHOD.CREATE)];
const update = [auth(), menuAccess(MENU.SALES_RETURN, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.SALES_RETURN, ACCESS_METHOD.DELETE)];

router
  .route('/')
  .post(...create, validate(validation.createSaleReturn), controller.createSaleReturn)
  .get(...read, validate(validation.getSaleReturns), controller.getSaleReturns);

router.get('/export/:format', ...read, validate(validation.exportSaleReturns), followupExport.exportReturns);

router
  .route('/:returnId')
  .get(...read, validate(validation.getSaleReturn), controller.getSaleReturn)
  .put(...update, validate(validation.updateSaleReturn), controller.updateSaleReturn)
  .delete(...remove, validate(validation.deleteSaleReturn), controller.deleteSaleReturn);

router.get('/:returnId/print', ...read, validate(validation.getSaleReturn), controller.printSaleReturn);

router.get(
  '/:returnId/export/:format',
  ...read,
  validate(validation.exportSaleReturn),
  exportDocument('return', (id, req) => service.getSaleReturnDetail(id, req.site.id, req.user), 'returnId')
);

const decide = [auth(), menuAccess(MENU.SALES_RETURN_APPROVAL, ACCESS_METHOD.UPDATE)];
router.post('/:returnId/submit', ...update, validate(validation.postSaleReturn), controller.postSaleReturn);
router.post('/:returnId/approve', ...decide, validate(validation.approveSaleReturn), controller.approveSaleReturn);
router.post('/:returnId/reject', ...decide, validate(validation.rejectSaleReturn), controller.rejectSaleReturn);
// Legacy /post now submits for approval; it never bypasses the configured plan.
// posting makes the journal and changes the invoice: the accounting period is checked in the service
router.post('/:returnId/post', ...update, validate(validation.postSaleReturn), controller.postSaleReturn);
// voiding reverses the journal of a posted return: delete-level, like voiding a quote or an invoice
router.post('/:returnId/void', ...remove, validate(validation.voidSaleReturn), controller.voidSaleReturn);
// paying the credit back in cash makes a journal (update-level, like posting); undoing it reverses that journal
router.post('/:returnId/refund', ...update, validate(validation.getSaleReturn), controller.refundSaleReturn);
router.post(
  '/:returnId/refund-requests',
  ...update,
  validate(validation.requestSaleReturnRefund),
  controller.requestSaleReturnRefund
);
router.post('/:returnId/refund/void', ...remove, validate(validation.unrefundSaleReturn), controller.unrefundSaleReturn);
// using credit on another invoice makes a journal (update-level); undoing it reverses that journal (delete-level)
router.post('/:returnId/apply', ...update, validate(validation.applyReturnCredit), controller.applyReturnCredit);
router.post(
  '/:returnId/applications/:applicationId/void',
  ...remove,
  validate(validation.unapplyReturnCredit),
  controller.unapplyReturnCredit
);

module.exports = router;
