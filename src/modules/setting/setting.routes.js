const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const apiTokenAuth = require('../../middlewares/apiTokenAuth');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const settingController = require('./setting.controller');
const settingValidation = require('./setting.validations');

const resetController = require('../transactionReset/transactionReset.controller');
const resetValidation = require('../transactionReset/transactionReset.validations');

const { upload } = require('../../utils/multer');
const importController = require('../settingsImport/settingsImport.controller')('NUMBER_FORMAT');
const importValidation = require('../productImport/productImport.validations');

const router = express.Router();

router.delete(
  '/transactions',
  auth(),
  menuAccess(MENU.SETTING_TRANSACTION_RESET, ACCESS_METHOD.DELETE),
  resetController.requireSuperadmin,
  validate(resetValidation.resetTransactions),
  resetController.resetTransactions
);

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router.route('/number-formats/import/template').get(accessMiddleware(importController.template).read);
router
  .route('/number-formats/import')
  .post(
    accessMiddleware(
      upload.single('file'),
      importValidation.validateUpload(importValidation.preview),
      importController.preview
    ).create
  );
router
  .route('/number-formats/commit/import')
  .post(
    accessMiddleware(
      upload.single('file'),
      importValidation.validateUpload(importValidation.commit),
      importController.commit
    ).create
  );

// Number Format routes
router
  .route('/number-formats')
  .post(accessMiddleware(validate(settingValidation.createNumberFormat), settingController.createNumberFormat).create)
  .get(accessMiddleware(validate(settingValidation.getNumberFormats), settingController.getNumberFormats).read);

// every type a format can be made for, with its default number and the site's format; before `/:numberFormatId`
router.route('/number-formats/types').get(accessMiddleware(settingController.getNumberTypes).read);

router
  .route('/number-formats/:numberFormatId')
  .get(accessMiddleware(validate(settingValidation.getNumberFormatDetail), settingController.getNumberFormatDetail).read)
  .put(accessMiddleware(validate(settingValidation.updateNumberFormat), settingController.updateNumberFormat).update)
  .delete(accessMiddleware(validate(settingValidation.deleteNumberFormat), settingController.deleteNumberFormat).delete);

// Find or create a PPN tax for an external app (token only; the accounts come from the account mapping)
router.route('/taxes/ensure').post(apiTokenAuth(), validate(settingValidation.ensureTax), settingController.ensureTax);

// Account Mapping routes
router.route('/account-mappings').get(accessMiddleware(settingController.getAccountMappings).read);

router
  .route('/account-mappings/batch')
  .put(
    accessMiddleware(validate(settingValidation.batchUpdateAccountMappings), settingController.batchUpdateAccountMappings)
      .update
  );

router.route('/account-mappings/seed').post(accessMiddleware(settingController.seedAccountMappings).create);

router
  .route('/account-mappings/:mappingId')
  .put(accessMiddleware(validate(settingValidation.updateAccountMapping), settingController.updateAccountMapping).update);

// General Setting routes
router
  .route('/general-settings')
  .get(accessMiddleware(settingController.getGeneralSetting).read)
  .put(accessMiddleware(validate(settingValidation.updateGeneralSetting), settingController.updateGeneralSetting).update);

// Pending Change Setting routes
router
  .route('/pending-changes')
  .get(accessMiddleware(settingController.getPendingChangeSetting).read)
  .put(
    accessMiddleware(validate(settingValidation.updatePendingChangeSetting), settingController.updatePendingChangeSetting)
      .update
  );

module.exports = router;
