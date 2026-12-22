const express = require('express');
const validate = require('../../middlewares/validate');
const accountController = require('./account.controller');
const accountValidation = require('./account.validations');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { upload } = require('../../utils/multer');
const { FILE_UPLOAD_FIELD } = require('./account.constant');

const openingImportController = require('./openingBalance.importController');
const openingImportValidation = require('./openingBalance.importValidations');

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

router.route('/coa').get(accessMiddleware(accountController.getCOA).read);
router
  .route('/filtered')
  .get(accessMiddleware(validate(accountValidation.getFilteredAccounts), accountController.getFilteredAccounts).read);

router
  .route('/simple')
  .get(accessMiddleware(validate(accountValidation.getSimpleAccounts), accountController.getSimpleAccounts).read);

// Export & import template
router.route('/export').get(accessMiddleware(accountController.exportAccounts).read);
router.route('/import/template').get(accessMiddleware(accountController.downloadImportTemplate).read);

// Opening imports only fill the editor. Saving a draft and publishing retain their existing endpoints.
router
  .route('/opening-balance/import/template')
  .get(accessMiddleware(openingImportController.template).read)
  .post(accessMiddleware(validate(openingImportValidation.template), openingImportController.template).create);
router
  .route('/opening-balance/import')
  .post(
    accessMiddleware(
      upload.single('file'),
      openingImportValidation.validateUpload(openingImportValidation.preview),
      openingImportController.preview
    ).create
  );
router
  .route('/opening-balance/import/apply')
  .post(
    accessMiddleware(
      upload.single('file'),
      openingImportValidation.validateUpload(openingImportValidation.apply),
      openingImportController.apply
    ).create
  );

// Draft beginning balance
router.route('/get/draft-start-amount').get(accessMiddleware(accountController.getDraftCashAccount).read);
router.route('/get/draft-start-amount/logs').get(accessMiddleware(accountController.getAccountDraftLogs).read);
router
  .route('/set/draft-start-amount')
  .post(accessMiddleware(validate(accountValidation.draftInitCashAccount), accountController.draftCashAccount).create);

// Publish beginning balance
router
  .route('/set/save-start-amount')
  .post(accessMiddleware(validate(accountValidation.commitCashAccount), accountController.commitCashAccount).create);

// Import account
router
  .route('/import')
  .post(
    accessMiddleware(
      upload.single(FILE_UPLOAD_FIELD),
      validate(accountValidation.importAccountFile),
      accountController.importAccount
    ).create
  );
router
  .route('/commit/import')
  .post(
    accessMiddleware(
      upload.single(FILE_UPLOAD_FIELD),
      validate(accountValidation.confirmImportAccount),
      accountController.confirmImportAccount
    ).create
  );

// Category info (possible sub, possible head, suggested account number) — call when user selects a category
router
  .route('/category-info/:categoryId')
  .get(accessMiddleware(validate(accountValidation.getCategoryInfo), accountController.getCategoryInfo).read);

// Archive / unarchive
router.route('/:accountId/archive').patch(accessMiddleware(accountController.archiveAccount).update);

router
  .route('/:accountId')
  .get(accessMiddleware(accountController.getAccount).read)
  .patch(accessMiddleware(validate(accountValidation.updateAccount), accountController.updateAccount).update);

// Reset account to default
router.route('/reset/status').get(accessMiddleware(accountController.getAccountResetStatus).read);
router
  .route('/reset')
  .post(accessMiddleware(validate(accountValidation.resetAccount), accountController.resetAccount).create);

module.exports = router;
