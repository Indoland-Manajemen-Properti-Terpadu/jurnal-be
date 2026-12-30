const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const tagController = require('./tag.controller');
const tagValidation = require('./tag.validations');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [
    auth(),
    menuAccess.any(
      [
        MENU.SETTING,
        MENU.PRODUCT,
        MENU.PURCHASE,
        MENU.PURCHASE_PAYMENT_REQUEST,
        MENU.PURCHASE_PAYMENT,
        MENU.PURCHASE_RETURN,
        MENU.PURCHASE_APPROVAL_PAY,
        MENU.GENLEDGER,
        MENU.GENLEDGER_BB,
        MENU.GENLEDGER_PL,
        MENU.GENLEDGER_TB,
        MENU.GENLEDGER_EC,
        MENU.AR_AGING,
        MENU.AP_AGING,
        MENU.BUDGET,
      ],
      ACCESS_METHOD.READ
    ),
    ...additionalMiddlewares,
  ],
  update: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router
  .route('/')
  .post(accessMiddleware(validate(tagValidation.createTag), tagController.createTag).create)
  .get(accessMiddleware(validate(tagValidation.getTags), tagController.getTags).read);

router
  .route('/:tagId')
  .get(accessMiddleware(validate(tagValidation.getTagDetail), tagController.getTagDetail).read)
  .put(accessMiddleware(validate(tagValidation.updateTag), tagController.updateTag).update)
  .delete(accessMiddleware(validate(tagValidation.deleteTag), tagController.deleteTag).delete);

module.exports = router;
