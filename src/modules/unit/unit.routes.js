const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const unitController = require('./unit.controller');
const unitValidation = require('./unit.validations');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.PRODUCT, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.PRODUCT, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.PRODUCT, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.PRODUCT, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router
  .route('/')
  .post(accessMiddleware(validate(unitValidation.createUnit), unitController.createUnit).create)
  .get(accessMiddleware(validate(unitValidation.getUnits), unitController.getUnits).read);

router
  .route('/:unitId')
  .get(accessMiddleware(validate(unitValidation.getUnitDetail), unitController.getUnitDetail).read)
  .put(accessMiddleware(validate(unitValidation.updateUnit), unitController.updateUnit).update)
  .delete(accessMiddleware(validate(unitValidation.deleteUnit), unitController.deleteUnit).delete);

module.exports = router;
