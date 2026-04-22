const express = require('express');
const validate = require('../../middlewares/validate');
const journalTransactionController = require('./journal.controller');
const journalValidation = require('./journal.validations');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { upload } = require('../../utils/multer');
const { LIMIT_FILE_UPLOAD, FILE_UPLOAD_FIELD } = require('./journal.constant');
const checkPeriodLock = require('../../middlewares/checkPeriodLock');
const { JournalTransaction } = require('./journal.model');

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
      checkPeriodLock,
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

// Pre-fetch middleware to set req.journalDate before period lock check on DELETE
const prefetchJournalDate = async (req, _, next) => {
  try {
    const journal = await JournalTransaction.findOne({ _id: req.params.journalId }).lean();
    if (journal) req.journalDate = journal.transactionDate;
    next();
  } catch (e) {
    next(e);
  }
};

router.route('/:journalId').delete(
  accessMiddleware(
    prefetchJournalDate,
    checkPeriodLock,
    journalTransactionController.deleteJournalTransaction
  ).delete
);

router
  .route('/import')
  .post(
    accessMiddleware(
      upload.single(FILE_UPLOAD_FIELD),
      checkPeriodLock,
      journalTransactionController.importJournalTransaction
    ).create
  );

router
  .route('/audit-logs')
  .get(accessMiddleware(journalTransactionController.getJournalAuditLogs).read);

router
  .route('/audit-logs/:id')
  .get(accessMiddleware(journalTransactionController.getJournalAuditLogDetail).read);

module.exports = router;
