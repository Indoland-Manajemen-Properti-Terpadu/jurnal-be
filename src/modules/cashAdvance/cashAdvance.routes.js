const express = require('express');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const validate = require('../../middlewares/validate');
const idempotency = require('../../middlewares/idempotency');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./cashAdvance.controller');
const validation = require('./cashAdvance.validations');

const router = express.Router();
const guard = (menu, method) => [auth(), menuAccess(menu, method)];
const guardAny = (menus, method) => [auth(), menuAccess.any(menus, method)];
const { READ, CREATE, UPDATE, DELETE } = ACCESS_METHOD;
const CA = MENU.CASH_ADVANCE;
const CA_APPROVAL = MENU.CASH_ADVANCE_APPROVAL;

router.get('/eligible-for-expense', ...guard(CA, READ), controller.eligibleForExpense);
router
  .route('/')
  .get(...guardAny([CA, CA_APPROVAL], READ), validate(validation.list), controller.list)
  .post(...guard(CA, CREATE), validate(validation.create), idempotency(), controller.create);
router
  .route('/:advanceId')
  .get(...guardAny([CA, CA_APPROVAL], READ), validate(validation.get), controller.get)
  .put(...guard(CA, UPDATE), validate(validation.update), idempotency(), controller.update);
router.post('/:advanceId/submit', ...guard(CA, CREATE), validate(validation.action), idempotency(), controller.submit);
router.post(
  '/:advanceId/verify',
  ...guardAny([CA, CA_APPROVAL], UPDATE),
  validate(validation.verify),
  idempotency(),
  controller.verify
);
router.post(
  '/:advanceId/return',
  ...guard(CA_APPROVAL, UPDATE),
  validate(validation.reason),
  idempotency(),
  controller.returnForCorrection
);
router.post('/:advanceId/cancel', ...guard(CA, DELETE), validate(validation.reason), idempotency(), controller.cancel);
router.post(
  '/:advanceId/payout-request',
  ...guardAny([CA, CA_APPROVAL], READ),
  ...guard(MENU.PURCHASE_PAYMENT_REQUEST, CREATE),
  validate(validation.paymentRequest),
  idempotency(),
  controller.createPayoutRequest
);
router.post(
  '/:advanceId/reimbursement-request',
  ...guardAny([CA, CA_APPROVAL], READ),
  ...guard(MENU.PURCHASE_PAYMENT_REQUEST, CREATE),
  validate(validation.paymentRequest),
  idempotency(),
  controller.createReimbursementRequest
);
router.post('/:advanceId/refunds', ...guard(CA, UPDATE), validate(validation.refund), idempotency(), controller.refund);
router.post('/:advanceId/close', ...guard(CA, UPDATE), validate(validation.close), idempotency(), controller.close);

module.exports = router;
