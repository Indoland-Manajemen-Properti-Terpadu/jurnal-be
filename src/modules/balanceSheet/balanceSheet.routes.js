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

module.exports = router;
