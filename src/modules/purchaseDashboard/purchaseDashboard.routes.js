const express = require('express');
const Joi = require('joi');
const periodQuery = require('../purchase/purchase.period.validation');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const validate = require('../../middlewares/validate');
const { objectId } = require('../../validations/custom.validation');
const controller = require('./purchaseDashboard.controller');
const { CHAIN_TYPES } = require('./purchaseDashboard.service');
const { ACTION_TARGET_TYPES } = require('./purchaseDashboard.logic');

const router = express.Router();

// anyone in the purchase flow sees the summary; each part (and each action) follows the user's own rights,
// and the payables need the purchase report right (checked in the service)
const read = [
  auth(),
  menuAccess.any(
    [
      MENU.PURCHASE,
      MENU.PURCHASE_FPPBJ,
      MENU.PURCHASE_FPPBJ_VERIFY,
      MENU.PURCHASE_RECEIPT,
      MENU.PURCHASE_RETURN,
      MENU.PURCHASE_PAYMENT_REQUEST,
      MENU.PURCHASE_PAYMENT,
      MENU.PURCHASE_APPROVAL_PROC,
      MENU.PURCHASE_APPROVAL_REORDER,
      MENU.PURCHASE_APPROVAL_PRICE,
      MENU.PURCHASE_APPROVAL_BAPP,
      MENU.PURCHASE_APPROVAL_PAY,
      MENU.PURCHASE_REPORT,
    ],
    ACCESS_METHOD.READ
  ),
];

router.get('/summary', ...read, validate({ query: Joi.object().keys(periodQuery) }), controller.getSummary);
router.get(
  '/actions',
  ...read,
  validate({ query: Joi.object().keys({ ...periodQuery, targetType: Joi.string().valid(...ACTION_TARGET_TYPES) }) }),
  controller.getActions
);
// every document linked to one document ("Alur pembelian")
router.get(
  '/chain',
  ...read,
  validate({
    query: Joi.object().keys({
      type: Joi.string()
        .valid(...Object.keys(CHAIN_TYPES))
        .required(),
      id: Joi.string().custom(objectId).required(),
    }),
  }),
  controller.getChain
);
// decimal precision and separation of duties for the purchase screens
router.get('/config', ...read, controller.getConfig);

module.exports = router;
