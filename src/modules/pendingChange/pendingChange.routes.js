const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const pendingChangeValidation = require('./pendingChange.validations');
const pendingChangeController = require('./pendingChange.controller');

const router = express.Router();

router
  .route('/')
  .get(auth(), validate(pendingChangeValidation.getPendingChanges), pendingChangeController.getPendingChanges);

router
  .route('/count')
  .get(auth(), validate(pendingChangeValidation.getPendingChangesCount), pendingChangeController.getPendingChangesCount);

router
  .route('/settings')
  .get(auth(), pendingChangeController.getPendingChangeSetting)
  .put(
    auth(),
    validate(pendingChangeValidation.updatePendingChangeSetting),
    pendingChangeController.updatePendingChangeSetting
  );

router.route('/run-auto-approve').post(auth(), pendingChangeController.runAutoApproveJob);

router
  .route('/approve-all')
  .put(auth(), validate(pendingChangeValidation.approveAllPendingChanges), pendingChangeController.approveAllPendingChanges);

router
  .route('/:pendingChangeId/approve')
  .put(auth(), validate(pendingChangeValidation.approvePendingChange), pendingChangeController.approvePendingChange);

module.exports = router;
