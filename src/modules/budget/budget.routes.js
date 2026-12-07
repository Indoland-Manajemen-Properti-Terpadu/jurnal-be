const express = require('express');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const validate = require('../../middlewares/validate');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./budget.controller');
const validations = require('./budget.validations');

const router = express.Router();
router.get('/accounts', auth(), menuAccess(MENU.BUDGET, ACCESS_METHOD.READ), controller.accounts);
router.get('/', auth(), menuAccess(MENU.BUDGET, ACCESS_METHOD.READ), validate(validations.list), controller.list);
router.post('/', auth(), menuAccess(MENU.BUDGET, ACCESS_METHOD.CREATE), validate(validations.create), controller.create);
router.get(
  '/:year/evidence',
  auth(),
  menuAccess(MENU.BUDGET, ACCESS_METHOD.READ),
  validate(validations.evidence),
  controller.evidence
);
router.get('/:year', auth(), menuAccess(MENU.BUDGET, ACCESS_METHOD.READ), validate(validations.get), controller.get);
router.get(
  '/:year/export/:format',
  auth(),
  menuAccess(MENU.BUDGET, ACCESS_METHOD.READ),
  validate(validations.export),
  controller.export
);
router.put('/:year', auth(), menuAccess(MENU.BUDGET, ACCESS_METHOD.UPDATE), validate(validations.update), controller.update);
router.post(
  '/:year/submit',
  auth(),
  menuAccess(MENU.BUDGET, ACCESS_METHOD.UPDATE),
  validate(validations.get),
  controller.submit
);
router.post(
  '/:year/approve',
  auth(),
  menuAccess(MENU.BUDGET_APPROVAL, ACCESS_METHOD.UPDATE),
  validate(validations.approve),
  controller.approve
);
router.post(
  '/:year/reject',
  auth(),
  menuAccess(MENU.BUDGET_APPROVAL, ACCESS_METHOD.UPDATE),
  validate(validations.reject),
  controller.reject
);
module.exports = router;
