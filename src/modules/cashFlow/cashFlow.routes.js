const express = require('express');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const validate = require('../../middlewares/validate');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./cashFlow.controller');
const validations = require('./cashFlow.validations');

const router = express.Router();

const readAccess = (handler, schema = validations.getCashFlow) => [
  auth(),
  menuAccess(MENU.GENLEDGER_CF, ACCESS_METHOD.READ),
  validate(schema),
  handler,
];

router.route('/cash-flow').get(readAccess(controller.getCashFlow));
router.route('/cash-flow/transactions').get(readAccess(controller.getTransactions, validations.getTransactions));
router
  .route('/cash-flow/transactions/export/csv')
  .get(readAccess(controller.exportTransactions, validations.getTransactions));
router.route('/cash-flow/export/pdf').get(readAccess(controller.exportPdf));
router.route('/cash-flow/export/xlsx').get(readAccess(controller.exportXlsx));
router.route('/cash-flow/export/csv').get(readAccess(controller.exportCsv));
router.route('/cash-flow/print').get(readAccess(controller.printPdf));

router
  .route('/cash-flow/mappings')
  .get(auth(), menuAccess(MENU.SETTING_CASH_FLOW, ACCESS_METHOD.READ), controller.getMappings)
  .put(
    auth(),
    menuAccess(MENU.SETTING_CASH_FLOW, ACCESS_METHOD.UPDATE),
    validate(validations.updateMappings),
    controller.updateMappings
  );

module.exports = router;
