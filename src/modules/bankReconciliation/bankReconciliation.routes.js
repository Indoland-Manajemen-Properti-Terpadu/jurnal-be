const express = require('express');
const multer = require('multer');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { storage } = require('../../utils/multer');
const bankReconciliationController = require('./bankReconciliation.controller');
const bankReconciliationValidation = require('./bankReconciliation.validations');

const router = express.Router();
const importUpload = multer({
  storage,
  limits: { fileSize: 30 * 1024 * 1024 }, // 30MB file size limit
});

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.GENLEDGER, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
});

router
  .route('/bank-statements/import')
  .post(
    accessMiddleware(
      importUpload.single('file'),
      validate(bankReconciliationValidation.importBankStatements),
      bankReconciliationController.importBankStatements
    ).create
  );

router
  .route('/bank-statements/import/confirm')
  .post(
    accessMiddleware(
      validate(bankReconciliationValidation.confirmImportBankStatements),
      bankReconciliationController.confirmImportBankStatements
    ).create
  );

router
  .route('/bank-statements')
  .get(
    accessMiddleware(
      validate(bankReconciliationValidation.getBankStatements),
      bankReconciliationController.getBankStatements
    ).read
  );

router
  .route('/reconciliation/mapping-cash/:accountId')
  .get(
    accessMiddleware(
      validate(bankReconciliationValidation.getMappingCashList),
      bankReconciliationController.getMappingCashList
    ).read
  );

router
  .route('/reconciliation/mapping-cash/detail/:bankStatementId')
  .get(
    accessMiddleware(
      validate(bankReconciliationValidation.getMappingCashDetail),
      bankReconciliationController.getMappingCashDetail
    ).read
  );

router
  .route('/reconciliation/mapping-cash')
  .post(
    accessMiddleware(
      validate(bankReconciliationValidation.createMappingCash),
      bankReconciliationController.createMappingCash
    ).create
  );

// Harus sebelum '/reconciliation/:accountId' supaya "matches" tidak dibaca sebagai accountId.
router
  .route('/reconciliation/matches')
  .get(
    accessMiddleware(
      validate(bankReconciliationValidation.getReconciliationMatches),
      bankReconciliationController.getReconciliationMatches
    ).read
  );

router
  .route('/reconciliation/:accountId')
  .get(
    accessMiddleware(
      validate(bankReconciliationValidation.getReconciliationData),
      bankReconciliationController.getReconciliationData
    ).read
  );

router
  .route('/reconciliation/:accountId/unreconciled-journals')
  .get(
    accessMiddleware(
      validate(bankReconciliationValidation.getUnreconciledJournalDetails),
      bankReconciliationController.getUnreconciledJournalDetails
    ).read
  );

router
  .route('/reconciliation/bank-statements/:bankStatementId/journal-details')
  .get(
    accessMiddleware(
      validate(bankReconciliationValidation.getUnreconciledJournalDetailsByBankStatement),
      bankReconciliationController.getUnreconciledJournalDetailsByBankStatement
    ).read
  );

router
  .route('/reconciliation/match')
  .post(
    accessMiddleware(
      validate(bankReconciliationValidation.matchReconciliation),
      bankReconciliationController.matchReconciliation
    ).update
  );

router
  .route('/reconciliation/match-one-to-many')
  .post(
    accessMiddleware(
      validate(bankReconciliationValidation.matchReconciliationOneToMany),
      bankReconciliationController.matchReconciliationOneToMany
    ).update
  );

router
  .route('/reconciliation/match-multiple')
  .post(
    accessMiddleware(
      validate(bankReconciliationValidation.matchReconciliationMultipleOneToMany),
      bankReconciliationController.matchReconciliationMultipleOneToMany
    ).update
  );

router
  .route('/reconciliation/create-adjustment')
  .post(
    accessMiddleware(
      validate(bankReconciliationValidation.createReconciliationAdjustment),
      bankReconciliationController.createReconciliationAdjustment
    ).create
  );

router
  .route('/bank-statements/:bankStatementId')
  .delete(
    accessMiddleware(
      validate(bankReconciliationValidation.deleteBankStatement),
      bankReconciliationController.deleteBankStatement
    ).update
  );

router
  .route('/reconciliation/cancel/:matchId')
  .delete(
    accessMiddleware(
      validate(bankReconciliationValidation.cancelReconciliation),
      bankReconciliationController.cancelReconciliation
    ).update
  );

module.exports = router;
