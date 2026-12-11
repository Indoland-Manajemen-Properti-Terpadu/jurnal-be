const express = require('express');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const validate = require('../../middlewares/validate');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./generalLedger.controller');
const validations = require('./generalLedger.validations');

const router = express.Router();

const readAccess = (...middlewares) => [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.READ), ...middlewares];

router.route('/').get(readAccess(validate(validations.getGeneralLedger), controller.getGeneralLedger));

router.route('/export/pdf').get(readAccess(validate(validations.exportGeneralLedger), controller.exportGeneralLedgerPdf));
router.route('/export/xlsx').get(readAccess(validate(validations.exportGeneralLedger), controller.exportGeneralLedgerXlsx));
router.route('/export/csv').get(readAccess(validate(validations.exportGeneralLedger), controller.exportGeneralLedgerCsv));

module.exports = router;
