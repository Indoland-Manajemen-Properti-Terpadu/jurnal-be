const express = require('express');
const validate = require('../../middlewares/validate');
const journalTransactionController = require('./journal.controller');
const journalValidation = require('./journal.validations');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { upload } = require('../../utils/multer');
const { LIMIT_FILE_UPLOAD, FILE_UPLOAD_FIELD } = require('./journal.constant');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router
  .route('/')
  .post(
    accessMiddleware(
      upload.array(FILE_UPLOAD_FIELD, LIMIT_FILE_UPLOAD),
      validate(journalValidation.createJournal),
      journalTransactionController.createJournalTransaction
    ).create
  );

router
  .route('/account/:account')
  .get(
    accessMiddleware(
      validate(journalValidation.getJournalByAccount),
      journalTransactionController.getJournalTransactionByAccount
    ).read
  );

router
  .route('/account/:account/reconcile')
  .get(
    accessMiddleware(
      validate(journalValidation.getJournalByAccountReconcile),
      journalTransactionController.getJournalTransactionByAccountReconcile
    ).read
  );

router
  .route('/detail/:id')
  .get(
    accessMiddleware(validate(journalValidation.getJournalDetail), journalTransactionController.getJournalTransactionDetail)
      .read
  );

router.route('/:journalId').delete(accessMiddleware(journalTransactionController.deleteJournalTransaction).delete);

router
  .route('/import')
  .post(accessMiddleware(upload.single(FILE_UPLOAD_FIELD), journalTransactionController.importJournalTransaction).create);

module.exports = router;
