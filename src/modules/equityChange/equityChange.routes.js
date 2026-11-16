const express = require('express');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const validate = require('../../middlewares/validate');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./equityChange.controller');
const validations = require('./equityChange.validations');

const router = express.Router();

const readAccess = (handler) => [
  auth(),
  menuAccess(MENU.GENLEDGER_EC, ACCESS_METHOD.READ),
  validate(validations.getEquityChange),
  handler,
];

router.route('/equity-change').get(readAccess(controller.getEquityChange));
router.route('/equity-change/export/pdf').get(readAccess(controller.exportPdf));
router.route('/equity-change/export/xlsx').get(readAccess(controller.exportXlsx));
router.route('/equity-change/export/csv').get(readAccess(controller.exportCsv));
router.route('/equity-change/print').get(readAccess(controller.printPdf));

module.exports = router;
