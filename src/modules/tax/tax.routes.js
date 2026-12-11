const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const taxController = require('./tax.controller');
const taxValidation = require('./tax.validations');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.PRODUCT, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.PRODUCT, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.PRODUCT, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.PRODUCT, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router
  .route('/')
  .post(accessMiddleware(validate(taxValidation.createTax), taxController.createTax).create)
  .get(accessMiddleware(validate(taxValidation.getTaxes), taxController.getTaxes).read);

router
  .route('/:taxId')
  .get(accessMiddleware(validate(taxValidation.getTaxDetail), taxController.getTaxDetail).read)
  .put(accessMiddleware(validate(taxValidation.updateTax), taxController.updateTax).update)
  .delete(accessMiddleware(validate(taxValidation.deleteTax), taxController.deleteTax).delete);

module.exports = router;
