const express = require('express');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const validate = require('../../middlewares/validate');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./profitLoss.controller');
const validations = require('./profitLoss.validations');

const router = express.Router();

const readAccess = (...middlewares) => [auth(), menuAccess(MENU.GENLEDGER_PL, ACCESS_METHOD.READ), ...middlewares];

router.route('/profit-loss').get(readAccess(validate(validations.getProfitLoss), controller.getProfitLoss));
router.route('/profit-loss/export/pdf').get(readAccess(validate(validations.exportProfitLoss), controller.exportPdf));
router.route('/profit-loss/export/xlsx').get(readAccess(validate(validations.exportProfitLoss), controller.exportXlsx));
router.route('/profit-loss/export/csv').get(readAccess(validate(validations.exportProfitLoss), controller.exportCsv));
router.route('/profit-loss/print').get(readAccess(validate(validations.exportProfitLoss), controller.printPdf));

module.exports = router;
