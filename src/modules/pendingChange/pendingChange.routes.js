const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const pendingChangeValidation = require('./pendingChange.validations');
const pendingChangeController = require('./pendingChange.controller');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');

const router = express.Router();

const read = [auth(), menuAccess(MENU.SETTING_APPROVAL, ACCESS_METHOD.READ)];
const update = [auth(), menuAccess(MENU.SETTING_APPROVAL, ACCESS_METHOD.UPDATE)];

router
  .route('/')
  .get(...read, validate(pendingChangeValidation.getPendingChanges), pendingChangeController.getPendingChanges);

router
  .route('/count')
  .get(...read, validate(pendingChangeValidation.getPendingChangesCount), pendingChangeController.getPendingChangesCount);

router
  .route('/settings')
  .get(...read, pendingChangeController.getPendingChangeSetting)
  .put(
    ...update,
    validate(pendingChangeValidation.updatePendingChangeSetting),
    pendingChangeController.updatePendingChangeSetting
  );

router.route('/run-auto-approve').post(...update, pendingChangeController.runAutoApproveJob);

router
  .route('/approve-all')
  .put(
    ...update,
    validate(pendingChangeValidation.approveAllPendingChanges),
    pendingChangeController.approveAllPendingChanges
  );

router
  .route('/:pendingChangeId/approve')
  .put(...update, validate(pendingChangeValidation.approvePendingChange), pendingChangeController.approvePendingChange);

module.exports = router;
