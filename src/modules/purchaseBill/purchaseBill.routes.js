const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const checkPeriodLock = require('../../middlewares/checkPeriodLock');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { uploadAttachments } = require('../purchase/purchase.common');
const controller = require('./purchaseBill.controller');
const validation = require('./purchaseBill.validations');
const expenseImport = require('./purchaseBill.expenseImport.controller');
const importValidation = require('../productImport/productImport.validations');
const { upload } = require('../../utils/multer');

const router = express.Router();

// payment requests and vouchers are made from bills, returns against them
const read = [
  auth(),
  menuAccess.any(
    [MENU.PURCHASE, MENU.PURCHASE_PAYMENT_REQUEST, MENU.PURCHASE_PAYMENT, MENU.PURCHASE_RETURN, MENU.PURCHASE_APPROVAL_PAY],
    ACCESS_METHOD.READ
  ),
];
const create = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.CREATE)];
const update = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.DELETE)];
const report = [auth(), menuAccess(MENU.PURCHASE_REPORT, ACCESS_METHOD.READ)];
// releasing the retention pays out held money, so it has its own permission
const releaseCreate = [auth(), menuAccess(MENU.PURCHASE_RETENTION_RELEASE, ACCESS_METHOD.CREATE)];
// the reminders are for whoever works the bills or reads the payables report
const retentionTasks = [auth(), menuAccess.any([MENU.PURCHASE, MENU.PURCHASE_REPORT], ACCESS_METHOD.READ)];
// credit moves money between accounts, so it follows the payment permission
const creditRead = [auth(), menuAccess.any([MENU.PURCHASE, MENU.PURCHASE_PAYMENT], ACCESS_METHOD.READ)];
const creditApply = [auth(), menuAccess(MENU.PURCHASE_PAYMENT, ACCESS_METHOD.CREATE)];
const creditUndo = [auth(), menuAccess(MENU.PURCHASE_PAYMENT, ACCESS_METHOD.DELETE)];
const expenseRead = [auth(), menuAccess.any([MENU.EXPENSE, MENU.EXPENSE_APPROVAL], ACCESS_METHOD.READ)];
const expenseCreate = [auth(), menuAccess(MENU.EXPENSE, ACCESS_METHOD.CREATE)];
const expenseUpdate = [auth(), menuAccess(MENU.EXPENSE, ACCESS_METHOD.UPDATE)];
// Create rights are the expense authoring right; the service limits pre-posting cancellation to maker/Accounting.
const expenseCancel = [auth(), menuAccess(MENU.EXPENSE, ACCESS_METHOD.CREATE)];
const expenseDecide = [auth(), menuAccess(MENU.EXPENSE_APPROVAL, ACCESS_METHOD.UPDATE)];

router
  .route('/')
  .post(...create, validate(validation.createPurchaseBill), checkPeriodLock, controller.createPurchaseBill)
  .get(...read, validate(validation.getPurchaseBills), controller.getPurchaseBills);

router.get('/export', ...read, validate(validation.exportList), controller.exportList);

// the numbers of a bill before it is recorded (nothing is saved); same permission as recording it
router.post('/preview', ...create, validate(validation.previewPurchaseBill), controller.previewPurchaseBill);
router.get('/sources', ...read, validate(validation.getBillableSources), controller.getBillableSources);
router.get('/vendor-credits', ...creditRead, validate(validation.getVendorCredits), controller.getVendorCredits);

// Operational costs use the same PurchaseBill, Payment Request and voucher pipeline as vendor invoices.
router.get('/expenses/import/template', ...expenseRead, expenseImport.template);
router.post(
  '/expenses/import',
  ...expenseCreate,
  upload.single('file'),
  importValidation.validateUpload(importValidation.preview),
  expenseImport.preview
);
router.post(
  '/expenses/commit/import',
  ...expenseCreate,
  upload.single('file'),
  importValidation.validateUpload(importValidation.commit),
  expenseImport.commit
);
router
  .route('/expenses')
  .post(...expenseCreate, validate(validation.createExpenseDraft), controller.createExpenseDraft)
  .get(...expenseRead, validate(validation.getExpenses), controller.getExpenses);
router.get('/expenses/export', ...expenseRead, validate(validation.exportExpenseList), controller.exportExpenseList);
router.get(
  '/expenses/:expenseId/export',
  ...expenseRead,
  validate(validation.exportExpenseDocument),
  controller.exportExpenseDocument
);
router.get('/expenses/tags', ...expenseRead, validate(validation.getExpenseTags), controller.getExpenseTags);
router.post('/expenses/tags', ...expenseCreate, validate(validation.createExpenseTag), controller.createExpenseTag);
router.post('/expenses/preview', ...expenseCreate, validate(validation.previewExpenseDraft), controller.previewExpenseDraft);
router.get('/expenses/:expenseId', ...expenseRead, validate(validation.getExpense), controller.getExpense);
router.put('/expenses/:expenseId', ...expenseUpdate, validate(validation.updateExpenseDraft), controller.updateExpenseDraft);
router.post('/expenses/:expenseId/submit', ...expenseUpdate, validate(validation.submitExpense), controller.submitExpense);
router.post(
  '/expenses/:expenseId/preview',
  ...expenseUpdate,
  validate(validation.previewExpenseVerification),
  controller.previewExpenseVerification
);
router.post('/expenses/:expenseId/verify', ...expenseDecide, validate(validation.verifyExpense), controller.verifyExpense);
router.post('/expenses/:expenseId/return', ...expenseDecide, validate(validation.returnExpense), controller.returnExpense);
router.post(
  '/expenses/:expenseId/approve',
  ...expenseDecide,
  validate(validation.approveExpense),
  controller.approveExpense
);
router.post('/expenses/:expenseId/reject', ...expenseDecide, validate(validation.rejectExpense), controller.rejectExpense);
router.post('/expenses/:expenseId/cancel', ...expenseCancel, validate(validation.cancelExpense), controller.cancelExpense);
router.post(
  '/expenses/:expenseId/attachments',
  ...expenseUpdate,
  uploadAttachments,
  validate(validation.uploadExpenseAttachments),
  controller.uploadExpenseAttachments
);

// retention (retensi): held payable, reminders and the release document; declared before `/:billId`
router.get('/retention', ...report, validate(validation.getRetention), controller.getRetentionPayables);
router.get('/retention/tasks', ...retentionTasks, validate(validation.getRetentionTasks), controller.getRetentionTasks);
router.post(
  '/retention-releases/preview',
  ...releaseCreate,
  validate(validation.previewRetentionRelease),
  controller.previewRetentionRelease
);
router.post(
  '/retention-releases',
  ...releaseCreate,
  validate(validation.createRetentionRelease),
  checkPeriodLock,
  controller.createRetentionRelease
);

// reports: declared before `/:billId` so the path is not taken as a bill id
router.get('/payables/by-supplier', ...report, validate(validation.getPayablesBySupplier), controller.getPayablesBySupplier);
router.get(
  '/payables/by-supplier/export',
  ...report,
  validate(validation.getPayablesBySupplier),
  controller.exportPayablesBySupplier
);

router.get('/:billId/export', ...read, validate(validation.exportDocument), controller.exportDocument);

router.get('/:billId/print', ...read, validate(validation.getPurchaseBill), controller.printPurchaseBill);
router.patch('/:billId/tags', ...update, validate(validation.updatePurchaseBillTags), controller.updatePurchaseBillTags);
router
  .route('/:billId')
  .get(...read, validate(validation.getPurchaseBill), controller.getPurchaseBill)
  .put(...update, validate(validation.updatePurchaseBill), checkPeriodLock, controller.updatePurchaseBill);

router.post('/:billId/credit-applications', ...creditApply, validate(validation.applyCredit), controller.applyCredit);
router.post(
  '/:billId/credit-applications/:applicationId/void',
  ...creditUndo,
  validate(validation.unapplyCredit),
  controller.unapplyCredit
);

// verifying posts the journal: it also checks the accounting period in the service
router.post('/:billId/verify', ...update, validate(validation.verifyPurchaseBill), controller.verifyPurchaseBill);
router.post(
  '/:billId/reclassify-inventory-price-variance',
  ...update,
  validate(validation.getPurchaseBill),
  controller.reclassifyInventoryPriceVariance
);
router.post('/:billId/void', ...remove, validate(validation.voidPurchaseBill), controller.voidPurchaseBill);
// auth and permission first, so nobody without access can write files to disk
router.post(
  '/:billId/attachments',
  ...update,
  uploadAttachments,
  validate(validation.uploadAttachments),
  controller.uploadAttachments
);

module.exports = router;
