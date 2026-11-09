const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./approval.controller');
const validation = require('./approval.validations');

const router = express.Router();

const read = [auth(), menuAccess(MENU.SETTING_APPROVAL_FLOW, ACCESS_METHOD.READ)];
const update = [auth(), menuAccess(MENU.SETTING_APPROVAL_FLOW, ACCESS_METHOD.UPDATE)];

router.get('/', ...read, validate(validation.getApprovalRules), controller.getApprovalRules);
// declared before `/:key` so the path is not taken as a step key
router.get('/roles', ...read, controller.getSelectableRoles);
router.put('/:key', ...update, validate(validation.updateApprovalRule), controller.updateApprovalRule);

module.exports = router;
