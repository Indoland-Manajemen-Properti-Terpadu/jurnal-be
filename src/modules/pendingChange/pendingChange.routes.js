const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const {
  MENU,
  ACCESS_METHOD
} = require('../../config/roles');
const pendingChangeValidation = require('./pendingChange.validations');
const pendingChangeController = require('./pendingChange.controller');

const router = express.Router();

router
  .route('/')
  .get(
    auth(),
    // Ideally this needs a specific menu access, reusing SALES for now or just generic auth
    // menuAccess(MENU.SALES, ACCESS_METHOD.READ),
    validate(pendingChangeValidation.getPendingChanges),
    pendingChangeController.getPendingChanges
  );

router
  .route('/count')
  .get(
    auth(),
    validate(pendingChangeValidation.getPendingChangesCount),
    pendingChangeController.getPendingChangesCount
  );

router
  .route('/approve-all')
  .put(
    auth(),
    // menuAccess(MENU.SALES, ACCESS_METHOD.WRITE),
    validate(pendingChangeValidation.approveAllPendingChanges),
    pendingChangeController.approveAllPendingChanges
  );

router
  .route('/:pendingChangeId/approve')
  .put(
    auth(),
    // menuAccess(MENU.SALES, ACCESS_METHOD.WRITE),
    validate(pendingChangeValidation.approvePendingChange),
    pendingChangeController.approvePendingChange
  );

module.exports = router;
