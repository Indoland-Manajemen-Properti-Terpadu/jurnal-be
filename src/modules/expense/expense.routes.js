const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { uploadAttachments } = require('../purchase/purchase.common');
const controller = require('./expense.controller');
const validation = require('./expense.validations');

const router = express.Router();

// the approval menu lets an approver open the expense that waits for them
const read = [auth(), menuAccess.any([MENU.EXPENSE, MENU.EXPENSE_APPROVAL], ACCESS_METHOD.READ)];
const create = [auth(), menuAccess(MENU.EXPENSE, ACCESS_METHOD.CREATE)];
const update = [auth(), menuAccess(MENU.EXPENSE, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.EXPENSE, ACCESS_METHOD.DELETE)];
// approving or rejecting: who may is set in Settings > Alur Persetujuan (it grants this menu to the chosen roles)
const decide = [auth(), menuAccess(MENU.EXPENSE_APPROVAL, ACCESS_METHOD.UPDATE)];
const readReport = [auth(), menuAccess(MENU.EXPENSE_REPORT, ACCESS_METHOD.READ)];
// money leaving cash/bank for an expense recorded as pay later has its own menu, so it can be given separately
const payRead = [auth(), menuAccess.any([MENU.EXPENSE_PAYMENT, MENU.EXPENSE], ACCESS_METHOD.READ)];
const payCreate = [auth(), menuAccess(MENU.EXPENSE_PAYMENT, ACCESS_METHOD.CREATE)];
const payRemove = [auth(), menuAccess(MENU.EXPENSE_PAYMENT, ACCESS_METHOD.DELETE)];

router
  .route('/')
  .post(...create, validate(validation.createExpense), controller.createExpense)
  .get(...read, validate(validation.getExpenses), controller.getExpenses);

// before `/:expenseId`, which would take "payments" and "reports" as an id
router.get('/reports/by-category', ...readReport, validate(validation.getExpenseReport), controller.getExpenseReport);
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
router.post('/:expenseId/approve', ...decide, validate(validation.approveExpense), controller.approveExpense);
router.post('/:expenseId/reject', ...decide, validate(validation.rejectExpense), controller.rejectExpense);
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
