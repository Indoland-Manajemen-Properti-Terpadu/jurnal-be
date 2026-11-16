const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./warehouse.controller');
const validation = require('./warehouse.validations');

const router = express.Router();

router
  .route('/')
  .post(
    auth(),
    menuAccess(MENU.STOCK, ACCESS_METHOD.CREATE),
    validate(validation.createWarehouse),
    controller.createWarehouse
  )
  .get(auth(), menuAccess(MENU.STOCK, ACCESS_METHOD.READ), validate(validation.getWarehouses), controller.getWarehouses);

router
  .route('/:warehouseId')
  .get(auth(), menuAccess(MENU.STOCK, ACCESS_METHOD.READ), validate(validation.getWarehouse), controller.getWarehouse)
  .put(
    auth(),
    menuAccess(MENU.STOCK, ACCESS_METHOD.UPDATE),
    validate(validation.updateWarehouse),
    controller.updateWarehouse
  )
  .delete(
    auth(),
    menuAccess(MENU.STOCK, ACCESS_METHOD.DELETE),
    validate(validation.deleteWarehouse),
    controller.deleteWarehouse
  );

module.exports = router;
