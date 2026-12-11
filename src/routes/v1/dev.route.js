const express = require('express');
const auth = require('../../middlewares/auth');
const devController = require('../../controllers/dev.controller');
const menuAccess = require('../../middlewares/menuAccess');
const validate = require('../../middlewares/validate');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { requireSuperadmin } = require('../../modules/transactionReset/transactionReset.controller');
const { resetTransactions } = require('../../modules/transactionReset/transactionReset.validations');

const router = express.Router();

router.use(auth());

router.post(
  '/reset-data',
  menuAccess(MENU.SETTING_TRANSACTION_RESET, ACCESS_METHOD.DELETE),
  requireSuperadmin,
  validate(resetTransactions),
  devController.resetData
);

module.exports = router;
