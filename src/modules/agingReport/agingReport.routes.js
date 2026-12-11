const express = require('express');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const validate = require('../../middlewares/validate');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./agingReport.controller');
const validations = require('./agingReport.validations');

const router = express.Router();
const ar = (...handlers) => [
  auth(),
  menuAccess(MENU.AR_AGING, ACCESS_METHOD.READ),
  validate(validations.receivable),
  ...handlers,
];
const ap = (...handlers) => [
  auth(),
  menuAccess(MENU.AP_AGING, ACCESS_METHOD.READ),
  validate(validations.payable),
  ...handlers,
];
router.route('/receivable-aging').get(ar(controller.handler('receivable')));
router.route('/receivable-aging/export/pdf').get(ar(controller.handler('receivable', 'pdf')));
router.route('/receivable-aging/export/xlsx').get(ar(controller.handler('receivable', 'xlsx')));
router.route('/receivable-aging/export/csv').get(ar(controller.handler('receivable', 'csv')));
router.route('/receivable-aging/print').get(ar(controller.handler('receivable', 'print')));
router.route('/payable-aging').get(ap(controller.handler('payable')));
router.route('/payable-aging/export/pdf').get(ap(controller.handler('payable', 'pdf')));
router.route('/payable-aging/export/xlsx').get(ap(controller.handler('payable', 'xlsx')));
router.route('/payable-aging/export/csv').get(ap(controller.handler('payable', 'csv')));
router.route('/payable-aging/print').get(ap(controller.handler('payable', 'print')));
module.exports = router;
