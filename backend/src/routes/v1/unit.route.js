const express = require('express');
const unitController = require('../../controllers/unit.controller');

const router = express.Router();

router
  .route('/')
  .get(unitController.getUnits)
  .post(unitController.createUnit);

router.route('/tenant-unit').post(unitController.updateTenantUnit)

module.exports = router;
