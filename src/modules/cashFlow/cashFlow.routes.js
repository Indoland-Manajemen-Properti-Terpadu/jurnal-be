const express = require('express');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const validate = require('../../middlewares/validate');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./cashFlow.controller');
const validations = require('./cashFlow.validations');

const router = express.Router();

const readAccess = (handler) => [
  auth(),
  menuAccess(MENU.GENLEDGER_CF, ACCESS_METHOD.READ),
  validate(validations.getCashFlow),
  handler,
];

router.route('/cash-flow').get(readAccess(controller.getCashFlow));
router.route('/cash-flow/export/pdf').get(readAccess(controller.exportPdf));
router.route('/cash-flow/export/xlsx').get(readAccess(controller.exportXlsx));
router.route('/cash-flow/export/csv').get(readAccess(controller.exportCsv));
router.route('/cash-flow/print').get(readAccess(controller.printPdf));

module.exports = router;
