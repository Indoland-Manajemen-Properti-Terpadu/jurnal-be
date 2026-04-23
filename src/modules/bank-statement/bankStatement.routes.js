const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { FILE_UPLOAD_FIELD } = require('./bankStatement.constant');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { upload } = require('../../utils/multer');
const bankStatementValidation = require('./bankStatement.validations');
const bankStatementController = require('./bankStatement.controller');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router
  .route('/import/:accountId')
  .post(
    accessMiddleware(
      upload.single(FILE_UPLOAD_FIELD),
      validate(bankStatementValidation.importBankStatement),
      bankStatementController.importBankStatement
    ).create
  );

router
  .route('/import')
  .post(
    accessMiddleware(validate(bankStatementValidation.importBankStatements), bankStatementController.importBankStatements)
      .create
  );

router
  .route('/:accountId')
  .get(accessMiddleware(validate(bankStatementValidation.getBankStatement), bankStatementController.getBankStatement).read)
  .post(
    accessMiddleware(validate(bankStatementValidation.submitBankStatement), bankStatementController.submitBankStatement)
      .create
  );

module.exports = router;
