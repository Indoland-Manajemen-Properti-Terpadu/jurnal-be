const express = require('express');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const validate = require('../../middlewares/validate');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./trialBalance.controller');
const validations = require('./trialBalance.validations');

const router = express.Router();

const readAccess = (...middlewares) => [auth(), menuAccess(MENU.GENLEDGER_TB, ACCESS_METHOD.READ), ...middlewares];

router.route('/trial-balance').get(readAccess(validate(validations.getTrialBalance), controller.getTrialBalance));
router.route('/trial-balance/export/pdf').get(readAccess(validate(validations.exportTrialBalance), controller.exportPdf));
router.route('/trial-balance/export/xlsx').get(readAccess(validate(validations.exportTrialBalance), controller.exportXlsx));
router.route('/trial-balance/export/csv').get(readAccess(validate(validations.exportTrialBalance), controller.exportCsv));
router.route('/trial-balance/print').get(readAccess(validate(validations.exportTrialBalance), controller.printPdf));

module.exports = router;
