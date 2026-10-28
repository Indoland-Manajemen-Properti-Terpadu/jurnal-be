const express = require('express');
const apiTokenAuth = require('../../middlewares/apiTokenAuth');
const backupController = require('./backup.controller');

const router = express.Router();

// database-wide operations (all tenants): operator/API token + IP allowlist only, never tenant users
router.use(apiTokenAuth({ requireSite: false }));

router.route('/').get(backupController.listBackups).post(backupController.backupDatabase);

router.route('/restore').post(backupController.restoreDatabase);

module.exports = router;
