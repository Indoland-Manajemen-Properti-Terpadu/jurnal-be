const express = require('express');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const validate = require('../../middlewares/validate');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./accountingPeriod.controller');
const validations = require('./accountingPeriod.validations');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router
  .route('/')
  .get(accessMiddleware(validate(validations.getPeriods), controller.getPeriods).read)
  .post(accessMiddleware(validate(validations.createPeriod), controller.createPeriod).create);

router.route('/check').get(accessMiddleware(validate(validations.checkDateLock), controller.checkDateLock).read);

router
  .route('/:id')
  .get(accessMiddleware(validate(validations.getPeriodById), controller.getPeriod).read)
  .patch(accessMiddleware(validate(validations.updatePeriod), controller.updatePeriod).update)
  .delete(accessMiddleware(validate(validations.deletePeriod), controller.deletePeriod).delete);

module.exports = router;
