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
const apiTokenAuth = require('../../middlewares/apiTokenAuth');

const router = express.Router();

const parseJournalPayload = (req, _, next) => {
  if (typeof req.body?.transactionDetail === 'string') {
    try {
      req.body.transactionDetail = JSON.parse(req.body.transactionDetail);
    } catch (e) {
      // let Joi validation catch format errors
    }
  }
  // multipart sends tags as a JSON array string, a comma separated string, or a single/repeated field
  const { tags } = req.body || {};
  if (typeof tags === 'string') {
    const trimmed = tags.trim();
    if (trimmed.startsWith('[')) {
      try {
        req.body.tags = JSON.parse(trimmed);
      } catch (e) {
        // let Joi validation catch format errors
      }
    } else {
      req.body.tags = trimmed
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
    }
  }
  next();
};

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router
  .route('/')
  .get(accessMiddleware(validate(journalValidation.getJournals), journalTransactionController.getJournalTransactions).read)
  .post(
    accessMiddleware(
      upload.array(FILE_UPLOAD_FIELD, LIMIT_FILE_UPLOAD),
      parseJournalPayload,
      validate(journalValidation.createJournal),
      checkPeriodLock,
      journalTransactionController.createJournalTransaction
    ).create
  );

// Export all journals matching the list filters, one route per format like the general ledger export
router
  .route('/export/xlsx')
  .get(accessMiddleware(validate(journalValidation.exportJournals), journalTransactionController.exportJournalsXlsx).read);
router
  .route('/export/csv')
  .get(accessMiddleware(validate(journalValidation.exportJournals), journalTransactionController.exportJournalsCsv).read);
router
  .route('/export/pdf')
  .get(accessMiddleware(validate(journalValidation.exportJournals), journalTransactionController.exportJournalsPdf).read);

// General journal report (Laporan > Jurnal Umum): chronological journals with debit and credit lines, with exports
router
  .route('/general-journal')
  .get(accessMiddleware(validate(journalValidation.getGeneralJournal), journalTransactionController.getGeneralJournal).read);
router
  .route('/general-journal/export/pdf')
  .get(
    accessMiddleware(validate(journalValidation.exportGeneralJournal), journalTransactionController.exportGeneralJournalPdf)
      .read
  );
router
  .route('/general-journal/export/xlsx')
  .get(
    accessMiddleware(validate(journalValidation.exportGeneralJournal), journalTransactionController.exportGeneralJournalXlsx)
      .read
  );
router
  .route('/general-journal/export/csv')
  .get(
    accessMiddleware(validate(journalValidation.exportGeneralJournal), journalTransactionController.exportGeneralJournalCsv)
      .read
  );
router
  .route('/general-journal/print')
  .get(
    accessMiddleware(validate(journalValidation.exportGeneralJournal), journalTransactionController.printGeneralJournal).read
  );

router
  .route('/external')
  .post(
    apiTokenAuth(),
    upload.array(FILE_UPLOAD_FIELD, LIMIT_FILE_UPLOAD),
    parseJournalPayload,
    validate(journalValidation.createJournal),
    checkPeriodLock,
    journalTransactionController.createExternalJournalTransaction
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
  .route('/account/:account/export/pdf')
  .get(
    accessMiddleware(
      validate(journalValidation.exportAccountTransactions),
      journalTransactionController.exportAccountTransactionsPdf
    ).read
  );
router
  .route('/account/:account/export/xlsx')
  .get(
    accessMiddleware(
      validate(journalValidation.exportAccountTransactions),
      journalTransactionController.exportAccountTransactionsXlsx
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

router
  .route('/detail/:id/export/pdf')
  .get(
    accessMiddleware(validate(journalValidation.exportJournalDetail), journalTransactionController.exportJournalDetailPdf)
      .read
  );
router
  .route('/detail/:id/export/xlsx')
  .get(
    accessMiddleware(validate(journalValidation.exportJournalDetail), journalTransactionController.exportJournalDetailXlsx)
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

router
  .route('/:journalId/void')
  .post(accessMiddleware(prefetchJournalDate, checkPeriodLock, journalTransactionController.voidJournalTransaction).delete);

router.route('/template/download').get(accessMiddleware(journalTransactionController.downloadImportTemplate).read);

router
  .route('/import/preview')
  .post(
    accessMiddleware(
      upload.single(FILE_UPLOAD_FIELD),
      validate(journalValidation.importJournalFile),
      journalTransactionController.previewJournalImport
    ).create
  );

router
  .route('/import')
  .post(
    accessMiddleware(
      upload.single(FILE_UPLOAD_FIELD),
      validate(journalValidation.importJournalFile),
      journalTransactionController.importJournalTransaction
    ).create
  );

router.route('/audit-logs').get(accessMiddleware(journalTransactionController.getJournalAuditLogs).read);

router.route('/audit-logs/:id').get(accessMiddleware(journalTransactionController.getJournalAuditLogDetail).read);

module.exports = router;
