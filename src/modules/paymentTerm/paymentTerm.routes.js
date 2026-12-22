const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const paymentTermController = require('./paymentTerm.controller');
const paymentTermValidation = require('./paymentTerm.validations');

const { upload } = require('../../utils/multer');
const importController = require('../settingsImport/settingsImport.controller')('PAYMENT_TERM');
const importValidation = require('../productImport/productImport.validations');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router.route('/import/template').get(accessMiddleware(importController.template).read);
router
  .route('/import')
  .post(
    accessMiddleware(
      upload.single('file'),
      importValidation.validateUpload(importValidation.preview),
      importController.preview
    ).create
  );
router
  .route('/commit/import')
  .post(
    accessMiddleware(
      upload.single('file'),
      importValidation.validateUpload(importValidation.commit),
      importController.commit
    ).create
  );

router
  .route('/')
  .post(accessMiddleware(validate(paymentTermValidation.createPaymentTerm), paymentTermController.createPaymentTerm).create)
  .get(accessMiddleware(validate(paymentTermValidation.getPaymentTerms), paymentTermController.getPaymentTerms).read);

// before /:paymentTermId: dropdown of active terms for a document type
router
  .route('/options')
  .get(
    accessMiddleware(validate(paymentTermValidation.getPaymentTermOptions), paymentTermController.getPaymentTermOptions).read
  );

router
  .route('/:paymentTermId')
  .get(
    accessMiddleware(validate(paymentTermValidation.getPaymentTermDetail), paymentTermController.getPaymentTermDetail).read
  )
  .put(accessMiddleware(validate(paymentTermValidation.updatePaymentTerm), paymentTermController.updatePaymentTerm).update)
  .delete(
    accessMiddleware(validate(paymentTermValidation.deletePaymentTerm), paymentTermController.deletePaymentTerm).delete
  );

router
  .route('/:paymentTermId/status')
  .patch(
    accessMiddleware(validate(paymentTermValidation.updatePaymentTermStatus), paymentTermController.updatePaymentTermStatus)
      .update
  );

module.exports = router;
