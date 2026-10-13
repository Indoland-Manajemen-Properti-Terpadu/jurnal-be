const express = require('express');
const auth = require('../../middlewares/auth');
const backupController = require('./backup.controller');

const router = express.Router();

router.route('/').get(auth(), backupController.listBackups).post(auth(), backupController.backupDatabase);

router.route('/restore').post(auth(), backupController.restoreDatabase);

module.exports = router;
