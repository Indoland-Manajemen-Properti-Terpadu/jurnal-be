const express = require('express');

const router = express.Router();

const reportController = require('./report.controller');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.REPORT, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.REPORT, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.REPORT, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.REPORT, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router.route('/journal-entry').get(accessMiddleware(reportController.getReportJournalEntry).read);
router.route('/balance').get(accessMiddleware(reportController.getReportBalance).read);

router.route('/income-statement').get(accessMiddleware(reportController.getIncomeStatement).read);

module.exports = router;
