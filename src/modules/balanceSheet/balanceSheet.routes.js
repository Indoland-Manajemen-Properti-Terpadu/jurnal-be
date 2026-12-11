const express = require('express');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const validate = require('../../middlewares/validate');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./balanceSheet.controller');
const validations = require('./balanceSheet.validations');

const router = express.Router();

const readAccess = (...middlewares) => [auth(), menuAccess(MENU.GENLEDGER_BB, ACCESS_METHOD.READ), ...middlewares];

router.route('/balance-sheet').get(readAccess(validate(validations.getBalanceSheet), controller.getBalanceSheet));
router.route('/balance-sheet/export/pdf').get(readAccess(validate(validations.exportBalanceSheet), controller.exportPdf));
router.route('/balance-sheet/export/xlsx').get(readAccess(validate(validations.exportBalanceSheet), controller.exportXlsx));
router.route('/balance-sheet/export/csv').get(readAccess(validate(validations.exportBalanceSheet), controller.exportCsv));
router.route('/balance-sheet/print').get(readAccess(validate(validations.exportBalanceSheet), controller.printPdf));

module.exports = router;
