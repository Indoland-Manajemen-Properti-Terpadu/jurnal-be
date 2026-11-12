const express = require('express');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const validate = require('../../middlewares/validate');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./budget.controller');
const validations = require('./budget.validations');

const router = express.Router();

const access = (method, ...middlewares) => [auth(), menuAccess(MENU.BUDGET, method), ...middlewares];

router
  .route('/')
  .get(access(ACCESS_METHOD.READ, validate(validations.getBudgets), controller.getBudgets))
  .post(access(ACCESS_METHOD.CREATE, validate(validations.createBudget), controller.createBudget));

router
  .route('/:budgetId')
  .get(access(ACCESS_METHOD.READ, validate(validations.getBudget), controller.getBudget))
  .patch(access(ACCESS_METHOD.UPDATE, validate(validations.updateBudget), controller.updateBudget))
  .delete(access(ACCESS_METHOD.DELETE, validate(validations.deleteBudget), controller.deleteBudget));

module.exports = router;
