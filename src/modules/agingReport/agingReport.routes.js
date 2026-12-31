const express = require('express');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const validate = require('../../middlewares/validate');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./agingReport.controller');
const validations = require('./agingReport.validations');

const router = express.Router();

// Making and downloading an export only reads the report, so every route needs the read right.
const mount = (path, menu, kind) => {
  const read = (schema, handler) => [auth(), menuAccess(menu, ACCESS_METHOD.READ), validate(schema), handler];
  const schemas = validations[kind];
  router.route(path).get(read(schemas.report, controller.report(kind)));
  router.route(`${path}/overview`).get(read(schemas.overview, controller.overview(kind)));
  router.route(`${path}/rows`).get(read(schemas.rows, controller.rows(kind)));
  router.route(`${path}/invoices`).get(read(schemas.invoices, controller.invoices(kind)));
  router.route(`${path}/export/pdf`).get(read(schemas.report, controller.file(kind, 'pdf')));
  router.route(`${path}/export/xlsx`).get(read(schemas.report, controller.file(kind, 'xlsx')));
  router.route(`${path}/export/csv`).get(read(schemas.report, controller.file(kind, 'csv')));
  router.route(`${path}/print`).get(read(schemas.report, controller.file(kind, 'pdf', 'inline')));
  router.route(`${path}/exports`).post(read(schemas.startExport, controller.startExport(kind)));
  router.route(`${path}/exports/:exportId`).get(read(schemas.exportJob, controller.getExport(kind)));
  router.route(`${path}/exports/:exportId/file`).get(read(schemas.exportJob, controller.downloadExport(kind)));
};
mount('/receivable-aging', MENU.AR_AGING, 'receivable');
mount('/payable-aging', MENU.AP_AGING, 'payable');
module.exports = router;
