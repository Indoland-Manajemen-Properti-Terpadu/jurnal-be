const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./department.controller');
const validation = require('./department.validations');

const router = express.Router();

// requesters pick a department on the purchase request without managing the master data
const read = [auth(), menuAccess.any([MENU.SETTING_DEPARTMENT, MENU.PURCHASE_FPPBJ], ACCESS_METHOD.READ)];
const create = [auth(), menuAccess(MENU.SETTING_DEPARTMENT, ACCESS_METHOD.CREATE)];
const update = [auth(), menuAccess(MENU.SETTING_DEPARTMENT, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.SETTING_DEPARTMENT, ACCESS_METHOD.DELETE)];

router
  .route('/')
  .post(...create, validate(validation.createDepartment), controller.createDepartment)
  .get(...read, validate(validation.getDepartments), controller.getDepartments);

router
  .route('/:departmentId')
  .get(...read, validate(validation.getDepartment), controller.getDepartment)
  .put(...update, validate(validation.updateDepartment), controller.updateDepartment)
  .delete(...remove, validate(validation.deleteDepartment), controller.deleteDepartment);

module.exports = router;
