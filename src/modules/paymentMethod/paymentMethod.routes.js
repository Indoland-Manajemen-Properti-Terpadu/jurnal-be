const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const paymentMethodController = require('./paymentMethod.controller');
const paymentMethodValidation = require('./paymentMethod.validations');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router
  .route('/')
  .post(
    accessMiddleware(validate(paymentMethodValidation.createPaymentMethod), paymentMethodController.createPaymentMethod)
      .create
  )
  .get(
    accessMiddleware(validate(paymentMethodValidation.getPaymentMethods), paymentMethodController.getPaymentMethods).read
  );

router.route('/seed').post(accessMiddleware(paymentMethodController.seedPaymentMethods).create);

router
  .route('/:paymentMethodId')
  .get(
    accessMiddleware(
      validate(paymentMethodValidation.getPaymentMethodDetail),
      paymentMethodController.getPaymentMethodDetail
    ).read
  )
  .put(
    accessMiddleware(validate(paymentMethodValidation.updatePaymentMethod), paymentMethodController.updatePaymentMethod)
      .update
  )
  .delete(
    accessMiddleware(validate(paymentMethodValidation.deletePaymentMethod), paymentMethodController.deletePaymentMethod)
      .delete
  );

module.exports = router;
