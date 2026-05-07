const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const paymentTermController = require('./paymentTerm.controller');
const paymentTermValidation = require('./paymentTerm.validations');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router
  .route('/')
  .post(accessMiddleware(validate(paymentTermValidation.createPaymentTerm), paymentTermController.createPaymentTerm).create)
  .get(accessMiddleware(validate(paymentTermValidation.getPaymentTerms), paymentTermController.getPaymentTerms).read);

router
  .route('/:paymentTermId')
  .get(
    accessMiddleware(validate(paymentTermValidation.getPaymentTermDetail), paymentTermController.getPaymentTermDetail).read
  )
  .put(
    accessMiddleware(validate(paymentTermValidation.updatePaymentTerm), paymentTermController.updatePaymentTerm).update
  )
  .delete(
    accessMiddleware(validate(paymentTermValidation.deletePaymentTerm), paymentTermController.deletePaymentTerm).delete
  );

module.exports = router;
