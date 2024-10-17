const express = require('express');
const validate = require('../../middlewares/validate');
const accountController = require('./account.controller');
const accountValidation = require('./account.validations');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { upload } = require('../../utils/multer');
const { FILE_UPLOAD_FIELD } = require('./account.constant');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router
  .route('/')
  .get(accessMiddleware(accountController.getAccounts).read)
  .post(accessMiddleware(validate(accountValidation.createAccount), accountController.createAccount).create)
  .delete(accessMiddleware(validate(accountValidation.deleteAccount), accountController.deleteAccount).delete);

router
  .route('/:accountId')
  .get(accessMiddleware(accountController.getAccount).read)
  .patch(accessMiddleware(validate(accountValidation.updateAccount), accountController.updateAccount).update);

router.route('/import').post(accessMiddleware(upload.single(FILE_UPLOAD_FIELD), accountController.importAccount).create);
router.route('/commit/import').post(accessMiddleware(accountController.confirmImportAccount).create);

router.route('/get/draft-start-amount').get(accessMiddleware(accountController.getDraftCashAccount).create);
router
  .route('/set/draft-start-amount')
  .post(accessMiddleware(validate(accountValidation.draftInitCashAccount), accountController.draftCashAccount).create);
router
  .route('/set/save-start-amount')
  .post(accessMiddleware(validate(accountValidation.commitCashAccount), accountController.commitCashAccount).create);
router
  .route('/set/save-start-amount/:draftId')
  .post(accessMiddleware(validate(accountValidation.commitCashAccount), accountController.commitCashAccount).create);

module.exports = router;
