const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./bankConnection.controller');
const validation = require('./bankConnection.validations');

const router = express.Router();

const access = (method, ...middlewares) => [auth(), menuAccess(MENU.BANK_CONNECTION, method), ...middlewares];

router.get('/banks', access(ACCESS_METHOD.READ, controller.listBanks));

router
  .route('/')
  .get(access(ACCESS_METHOD.READ, controller.listConnections))
  .post(access(ACCESS_METHOD.CREATE, validate(validation.connect), controller.connect));

router
  .route('/:connectionId')
  .get(access(ACCESS_METHOD.READ, validate(validation.connectionParams), controller.getConnectionStatus))
  .delete(access(ACCESS_METHOD.DELETE, validate(validation.connectionParams), controller.disconnect));

router.post('/:connectionId/token', access(ACCESS_METHOD.UPDATE, validate(validation.submitOtp), controller.submitOtp));
router.post('/:connectionId/rerun', access(ACCESS_METHOD.UPDATE, validate(validation.connectionParams), controller.rerun));
router.post('/:connectionId/sync', access(ACCESS_METHOD.UPDATE, validate(validation.sync), controller.syncStatements));

module.exports = router;
