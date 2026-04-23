const express = require('express');

const router = express.Router();
const reconController = require('./recon.controller');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const reconValidation = require('./recon.validations');

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router
  .route('/:accountId')
  .get(accessMiddleware(validate(reconValidation.getReconciliation), reconController.getReconciliation).read);

router
  .route('/match')
  .post(accessMiddleware(validate(reconValidation.matchReconciliation), reconController.matchReconciliation).create);

router
  .route('/create-adjustment')
  .post(accessMiddleware(validate(reconValidation.createAdjustment), reconController.createAdjustment).create);

router.route('/reconcile/:journalTransactionId').post(accessMiddleware(reconController.reconcile).create);

module.exports = router;
