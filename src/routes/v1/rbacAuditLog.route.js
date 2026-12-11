const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const rbacAuditLogValidation = require('../../validations/rbacAuditLog.validation');
const { rbacAuditLogController } = require('../../controllers');

const router = express.Router();

router
  .route('/')
  .get(
    auth(),
    menuAccess.any([MENU.SETTING_USER, MENU.SETTING_ROLE], ACCESS_METHOD.READ),
    validate(rbacAuditLogValidation.getRbacAuditLogs),
    rbacAuditLogController.getRbacAuditLogs
  );

module.exports = router;
