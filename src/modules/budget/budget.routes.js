const express = require('express');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const validate = require('../../middlewares/validate');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./budget.controller');
const validations = require('./budget.validations');

const router = express.Router();

const readAccess = (...middlewares) => [auth(), menuAccess(MENU.BUDGET, ACCESS_METHOD.READ), ...middlewares];
const exportQuery = validate(validations.exportBudgetIncomeStatement);

router.route('/budget-summary').get(readAccess(validate(validations.getBudgetSummary), controller.getBudgetSummary));
router
  .route('/budget-income-statement')
  .get(readAccess(validate(validations.getBudgetIncomeStatement), controller.getBudgetIncomeStatement));
router.route('/budget-income-statement/export/pdf').get(readAccess(exportQuery, controller.exportPdf));
router.route('/budget-income-statement/export/xlsx').get(readAccess(exportQuery, controller.exportXlsx));
router.route('/budget-income-statement/export/csv').get(readAccess(exportQuery, controller.exportCsv));
router.route('/budget-income-statement/print').get(readAccess(exportQuery, controller.printPdf));

const managementExport = validate(validations.exportBudgetManagement);
router
  .route('/budget-management')
  .get(readAccess(validate(validations.getBudgetManagement), controller.getBudgetManagement));
router.route('/budget-management/export/pdf').get(readAccess(managementExport, controller.exportManagementPdf));
router.route('/budget-management/export/xlsx').get(readAccess(managementExport, controller.exportManagementXlsx));
router.route('/budget-management/export/csv').get(readAccess(managementExport, controller.exportManagementCsv));
router.route('/budget-management/print').get(readAccess(managementExport, controller.printManagementPdf));

module.exports = router;
