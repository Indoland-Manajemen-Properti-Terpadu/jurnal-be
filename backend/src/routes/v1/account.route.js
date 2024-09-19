const express = require('express');
const validate = require('../../middlewares/validate');
const accountController = require('../../controllers/account.controller');
const accountValidation = require('../../validations/account.validation');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { upload } = require('../../utils/multer');
const { FILE_UPLOAD_FIELD } = require('../../modules/account/account.constant');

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
  .patch(accessMiddleware(validate(accountValidation.updateAccount), accountController.updateAccount).update);

router.route('/set/draft-start-amount').post(auth(), accountController.setStartAmount);
router.route('/set/save-start-amount').post(auth(), accountController.saveStartAmount);

router
  .route('/:accountId')
  .get(auth(), accountController.getAccount)
  .patch(accountController.updateAccount)
  .delete(accountController.deleteAccount);

router.route('/import').post(accessMiddleware(upload.single(FILE_UPLOAD_FIELD), accountController.importAccount).create);

module.exports = router;
