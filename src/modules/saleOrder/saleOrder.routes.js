const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./saleOrder.controller');
const validation = require('./saleOrder.validations');
const service = require('./saleOrder.service');
const { exportList } = require('../sale/saleList.export.controller');

const { exportDocument } = require('../sale/saleDocument.export.controller');

const router = express.Router();

const read = [auth(), menuAccess(MENU.SALES_ORDER, ACCESS_METHOD.READ)];
const create = [auth(), menuAccess(MENU.SALES_ORDER, ACCESS_METHOD.CREATE)];
const update = [auth(), menuAccess(MENU.SALES_ORDER, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.SALES_ORDER, ACCESS_METHOD.DELETE)];

router.get('/export/:format', ...read, validate(validation.getSaleOrders), exportList('orders', service.getSaleOrders));

router
  .route('/')
  .post(...create, validate(validation.createSaleOrder), controller.createSaleOrder)
  .get(...read, validate(validation.getSaleOrders), controller.getSaleOrders);

router.post('/from-quote/:quoteId', ...create, validate(validation.createFromQuote), controller.createFromQuote);

router
  .route('/:orderId')
  .get(...read, validate(validation.getSaleOrder), controller.getSaleOrder)
  .put(...update, validate(validation.updateSaleOrder), controller.updateSaleOrder)
  .delete(...remove, validate(validation.deleteSaleOrder), controller.deleteSaleOrder);

router.get('/:orderId/print', ...read, validate(validation.getSaleOrder), controller.printSaleOrder);
router.get(
  '/:orderId/export/:format',
  ...read,
  exportDocument('order', (id, req) => service.getSaleOrderDetail(id, req.site.id), 'orderId')
);
router.post('/:orderId/send', ...update, validate(validation.sendSaleOrder), controller.sendSaleOrder);
router.post('/:orderId/resend', ...update, validate(validation.resendSaleOrder), controller.resendSaleOrder);
router.post('/:orderId/confirm', ...update, validate(validation.confirmSaleOrder), controller.confirmSaleOrder);
router.post('/:orderId/duplicate', ...create, validate(validation.duplicateSaleOrder), controller.duplicateSaleOrder);
// cancelling an order is a delete-level action (like voiding a quote)
router.post('/:orderId/cancel', ...remove, validate(validation.cancelSaleOrder), controller.cancelSaleOrder);

module.exports = router;
