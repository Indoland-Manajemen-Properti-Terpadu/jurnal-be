const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { upload } = require('../../utils/multer');
const contactController = require('./contact.controller');
const contactValidation = require('./contact.validations');

const importController = require('../productImport/productImport.controller')('CONTACT');
const importValidation = require('../productImport/productImport.validations');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.CONTACT, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.CONTACT, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.CONTACT, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.CONTACT, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router.route('/import/template').get(accessMiddleware(importController.template).read);
router.route('/template/download').get(accessMiddleware(importController.template).read);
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
  .route('/export')
  .get(accessMiddleware(validate(contactValidation.exportContacts), contactController.exportContacts).read);
router.route('/sync').post(accessMiddleware(validate(contactValidation.syncContact), contactController.syncContact).create);

router
  .route('/groups')
  .post(accessMiddleware(validate(contactValidation.createContactGroup), contactController.createContactGroup).create)
  .get(accessMiddleware(validate(contactValidation.getContactGroups), contactController.getContactGroups).read);

router
  .route('/groups/:groupId')
  .put(accessMiddleware(validate(contactValidation.updateContactGroup), contactController.updateContactGroup).update)
  .delete(accessMiddleware(validate(contactValidation.deleteContactGroup), contactController.deleteContactGroup).delete);

router
  .route('/')
  .post(accessMiddleware(validate(contactValidation.createContact), contactController.createContact).create)
  .get(accessMiddleware(validate(contactValidation.getContacts), contactController.getContacts).read);

router
  .route('/simple')
  .get(accessMiddleware(validate(contactValidation.getSimpleContacts), contactController.getSimpleContacts).read);

router
  .route('/:contactId')
  .get(accessMiddleware(validate(contactValidation.getContactDetail), contactController.getContactDetail).read)
  .put(accessMiddleware(validate(contactValidation.updateContact), contactController.updateContact).update);

router
  .route('/external/:externalId')
  .get(
    accessMiddleware(
      validate(contactValidation.getContactDetailByExternalId),
      contactController.getContactDetailByExternalId
    ).read
  )
  .put(
    accessMiddleware(validate(contactValidation.updateContactByExternalId), contactController.updateContactByExternalId)
      .update
  );

router
  .route('/:contactId/archive')
  .patch(accessMiddleware(validate(contactValidation.archiveContact), contactController.archiveContact).delete);

router
  .route('/:contactId/unarchive')
  .patch(accessMiddleware(validate(contactValidation.unarchiveContact), contactController.unarchiveContact).delete);

module.exports = router;
