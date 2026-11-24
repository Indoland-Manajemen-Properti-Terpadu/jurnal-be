const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { uploadAttachments } = require('../purchase/purchase.common');
const controller = require('./expense.controller');
const validation = require('./expense.validations');

const router = express.Router();

const read = [auth(), menuAccess(MENU.EXPENSE, ACCESS_METHOD.READ)];
const create = [auth(), menuAccess(MENU.EXPENSE, ACCESS_METHOD.CREATE)];
const update = [auth(), menuAccess(MENU.EXPENSE, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.EXPENSE, ACCESS_METHOD.DELETE)];
// money leaving cash/bank for an expense recorded as pay later has its own menu, so it can be given separately
const payRead = [auth(), menuAccess.any([MENU.EXPENSE_PAYMENT, MENU.EXPENSE], ACCESS_METHOD.READ)];
const payCreate = [auth(), menuAccess(MENU.EXPENSE_PAYMENT, ACCESS_METHOD.CREATE)];
const payRemove = [auth(), menuAccess(MENU.EXPENSE_PAYMENT, ACCESS_METHOD.DELETE)];

router
  .route('/')
  .post(...create, validate(validation.createExpense), controller.createExpense)
  .get(...read, validate(validation.getExpenses), controller.getExpenses);

// before `/:expenseId`, which would take "payments" as an id
router.get('/payments', ...payRead, validate(validation.getExpensePayments), controller.getExpensePayments);
router.post(
  '/payments/:paymentId/void',
  ...payRemove,
  validate(validation.voidExpensePayment),
  controller.voidExpensePayment
);

router
  .route('/:expenseId')
  .get(...read, validate(validation.getExpense), controller.getExpense)
  .put(...update, validate(validation.updateExpense), controller.updateExpense);

router.post('/:expenseId/pay', ...payCreate, validate(validation.payExpense), controller.payExpense);
router.post('/:expenseId/void', ...remove, validate(validation.voidExpense), controller.voidExpense);
// proof of the expense; auth and permission first, so nobody without access can write files to disk
router.post(
  '/:expenseId/attachments',
  ...update,
  uploadAttachments,
  validate(validation.uploadAttachments),
  controller.uploadAttachments
);

module.exports = router;
