const express = require('express');

const router = express.Router();

const reportController = require('./report.controller');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const reportValidation = require('./report.validation');
const validate = require('../../middlewares/validate');

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.REPORT, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.REPORT, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.REPORT, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.REPORT, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router.route('/journal-entry').get(accessMiddleware(reportController.getReportJournalEntry).read);
router.route('/balance').get(accessMiddleware(reportController.getReportBalance).read);
router
  .route('/balance/download')
  .get(accessMiddleware(validate(reportValidation.download), reportController.downloadBalanceSheet).read);

router.route('/trial-balance').get(accessMiddleware(reportController.getTrialBalanceReport).read);
router
  .route('/trial-balance/download')
  .get(accessMiddleware(validate(reportValidation.download), reportController.downloadTrialBalanceReport).read);

router.route('/equity-changes').get(accessMiddleware(reportController.getEquityChangesReport).read);
router.route('/general-journal').get(accessMiddleware(reportController.getGeneralLedgerReport).read);

router
  .route('/income-statement')
  .get(accessMiddleware(validate(reportValidation.getIncomeStatement), reportController.getIncomeStatement).read);
router
  .route('/income-statement/download')
  .get(accessMiddleware(validate(reportValidation.download), reportController.downloadIncomeStatement).read);

module.exports = router;
