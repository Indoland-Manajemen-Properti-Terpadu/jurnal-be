const express = require('express');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const validate = require('../../middlewares/validate');
const menuAccess = require('../../middlewares/menuAccess');
const auth = require('../../middlewares/auth');
const { validateCreateContact } = require('./validation');
const { createContact, getMasterData, getContacts, getDetailContact } = require('./controller');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.CONTACT, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.CONTACT, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.CONTACT, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.CONTACT, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router.route('/master-data').get(accessMiddleware(getMasterData).read);

router
  .route('/')
  .post(accessMiddleware(validate(validateCreateContact), createContact).create)
  .get(accessMiddleware(getContacts).read);

router.route('/:contactId').get(accessMiddleware(getDetailContact).read);

module.exports = router;
