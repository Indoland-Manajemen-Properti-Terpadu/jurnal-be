const express = require('express');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const validate = require('../../middlewares/validate');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./accountingPeriod.controller');
const validations = require('./accountingPeriod.validations');

const router = express.Router();

// lock period and closing the books have their own menu: a journal editor must not be able to close or reopen the books
const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.PERIOD_CLOSING, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.PERIOD_CLOSING, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.PERIOD_CLOSING, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.PERIOD_CLOSING, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router
  .route('/')
  .get(accessMiddleware(validate(validations.getPeriods), controller.getPeriods).read)
  .post(accessMiddleware(validate(validations.createPeriod), controller.createPeriod).create);

// transaction forms ask whether a date is locked, so journal readers may call it too
router
  .route('/check')
  .get(
    auth(),
    menuAccess.any([MENU.PERIOD_CLOSING, MENU.GENLEDGER], ACCESS_METHOD.READ),
    validate(validations.checkDateLock),
    controller.checkDateLock
  );

router.route('/:id/reopen').post(accessMiddleware(validate(validations.reopenPeriod), controller.reopenPeriod).delete);

router
  .route('/:id')
  .get(accessMiddleware(validate(validations.getPeriodById), controller.getPeriod).read)
  .patch(accessMiddleware(validate(validations.updatePeriod), controller.updatePeriod).update)
  .delete(accessMiddleware(validate(validations.deletePeriod), controller.deletePeriod).delete);

module.exports = router;
