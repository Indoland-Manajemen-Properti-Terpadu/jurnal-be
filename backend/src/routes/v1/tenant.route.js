const express = require('express');
const tenantController = require('../../controllers/tenant.controller');

const router = express.Router();

router.route('/').get(tenantController.getTenants);

module.exports = router;
