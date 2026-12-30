const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const checkPeriodLock = require('../../middlewares/checkPeriodLock');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { upload } = require('../../utils/multer');
const saleController = require('./sale.controller');
const saleValidation = require('./sale.validations');
const saleReceivables = require('./sale.receivables.controller');
const saleService = require('./sale.service');
const { exportList } = require('./saleList.export.controller');

const { exportDocument } = require('./saleDocument.export.controller');
const importController = require('./saleImport.controller');
const importValidation = require('../productImport/productImport.validations');

const router = express.Router();

router.get('/import/template', auth(), menuAccess(MENU.SALES, ACCESS_METHOD.READ), importController.template);
router.post(
  '/import',
  auth(),
  menuAccess(MENU.SALES, ACCESS_METHOD.CREATE),
  upload.single('file'),
  importValidation.validateUpload(importValidation.preview),
  importController.preview
);
router.post(
  '/commit/import',
  auth(),
  menuAccess(MENU.SALES, ACCESS_METHOD.CREATE),
  upload.single('file'),
  importValidation.validateUpload(importValidation.commit),
  importController.commit
);

router.get(
  '/export/:format',
  auth(),
  menuAccess(MENU.SALES, ACCESS_METHOD.READ),
  validate(saleValidation.getSales),
  exportList('invoices', saleService.getSalesForExport, { paginated: false })
);

router
  .route('/')
  .post(
    (req, res, next) => {
      upload.array('attachments', 5)(req, res, (err) => {
        if (err) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
              message: 'File terlalu besar. Maksimal 5MB per file.',
            });
          }
          if (err.code === 'LIMIT_FILE_COUNT') {
            return res.status(400).json({
              message: 'Terlalu banyak file. Maksimal 5 file.',
            });
          }
          if (err.field) {
            return res.status(400).json({
              message: `Field "${err.field}" tidak dikenali. Gunakan "attachments".`,
            });
          }
          return res.status(400).json({
            message: err.message,
          });
        }
        next();
      });
    },
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.CREATE),
    validate(saleValidation.createSale),
    checkPeriodLock,
    saleController.createSale
  )
  .get(auth(), menuAccess(MENU.SALES, ACCESS_METHOD.READ), validate(saleValidation.getSales), saleController.getSales);

// one draft invoice per customer for the same charge and period (create-level, like creating an invoice)
router.post(
  '/bulk-recurring',
  auth(),
  menuAccess(MENU.SALES, ACCESS_METHOD.CREATE),
  validate(saleValidation.createRecurringInvoices),
  checkPeriodLock,
  saleController.createRecurringInvoices
);

// Public invoice link (no auth)
router.route('/public/:linkToken').get(validate(saleValidation.getPublicInvoice), saleController.getPublicInvoice);

router
  .route('/transaction/:transactionNumber')
  .get(
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.READ),
    validate(saleValidation.getSaleByTransactionNumber),
    saleController.getSaleByTransactionNumber
  );

router
  .route('/external/:externalId/late-fee')
  .put(
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.UPDATE),
    validate(saleValidation.syncLateFee),
    saleController.syncLateFee
  );

router
  .route('/external/:externalId/adjustment')
  .put(
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.UPDATE),
    validate(saleValidation.syncSaleAdjustment),
    saleController.syncSaleAdjustment
  );

router
  .route('/external/:externalId/items')
  .post(
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.UPDATE),
    validate(saleValidation.syncSaleAddItem),
    saleController.syncSaleAddItem
  );

router
  .route('/external/:externalId/add-item')
  .post(
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.UPDATE),
    validate(saleValidation.syncSaleAddItem),
    saleController.syncSaleAddItem
  );

router
  .route('/external/:externalId/items/:productIdentifier')
  .delete(
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.UPDATE),
    validate(saleValidation.syncSaleRemoveItem),
    saleController.syncSaleRemoveItem
  );

router
  .route('/external/:externalId/remove-item')
  .post(
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.UPDATE),
    validate(saleValidation.syncSaleRemoveItemPost),
    saleController.syncSaleRemoveItemPost
  );

router
  .route('/receivables/workbench')
  .get(
    auth(),
    menuAccess(MENU.SALES_REPORT, ACCESS_METHOD.READ),
    validate(saleValidation.getReceivablesWorkbench),
    saleReceivables.getOverview
  );

router
  .route('/receivables/workbench/customers')
  .get(
    auth(),
    menuAccess(MENU.SALES_REPORT, ACCESS_METHOD.READ),
    validate(saleValidation.getReceivablesWorkbenchCustomers),
    saleReceivables.getCustomers
  );

router
  .route('/receivables/workbench/invoices')
  .get(
    auth(),
    menuAccess(MENU.SALES_REPORT, ACCESS_METHOD.READ),
    validate(saleValidation.getReceivablesWorkbenchInvoices),
    saleReceivables.getInvoices
  );

router
  .route('/receivables/workbench/customers/:customerId')
  .get(
    auth(),
    menuAccess(MENU.SALES_REPORT, ACCESS_METHOD.READ),
    validate(saleValidation.getReceivablesWorkbenchCustomer),
    saleReceivables.getCustomerDetail
  );

router
  .route('/receivables/workbench/export')
  .get(
    auth(),
    menuAccess(MENU.SALES_REPORT, ACCESS_METHOD.READ),
    validate(saleValidation.exportReceivablesWorkbench),
    saleReceivables.exportCsv
  );

router.get(
  '/receivables/workbench/export/:format',
  auth(),
  menuAccess(MENU.SALES_REPORT, ACCESS_METHOD.READ),
  validate(saleValidation.exportReceivablesWorkbenchFile),
  require('./saleFollowup.export.controller').exportReceivables
);

router
  .route('/receivables/by-customer')
  .get(
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.READ),
    validate(saleValidation.getReceivablesByCustomer),
    saleController.getReceivablesByCustomer
  );

router
  .route('/receivables/aging')
  .get(
    auth(),
    menuAccess(MENU.SALES_REPORT, ACCESS_METHOD.READ),
    validate(saleValidation.getReceivablesAging),
    saleController.getReceivablesAging
  );

router
  .route('/receivables/aging/invoices')
  .get(
    auth(),
    menuAccess(MENU.SALES_REPORT, ACCESS_METHOD.READ),
    validate(saleValidation.getReceivableInvoices),
    saleController.getReceivableInvoices
  );

router
  .route('/receivables/aging/export')
  .get(
    auth(),
    menuAccess(MENU.SALES_REPORT, ACCESS_METHOD.READ),
    validate(saleValidation.getReceivablesAging),
    saleController.exportReceivablesAging
  );

router
  .route('/receivables/summary')
  .get(
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.READ),
    validate(saleValidation.getReceivableSummary),
    saleController.getReceivableSummary
  );

router.get('/overview', auth(), menuAccess(MENU.SALES_OVERVIEW, ACCESS_METHOD.READ), saleController.getSaleOverview);

router
  .route('/status-counts')
  .get(
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.READ),
    validate(saleValidation.getStatusCounts),
    saleController.getStatusCounts
  );

router
  .route('/customer/:customerId')
  .get(
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.READ),
    validate(saleValidation.getSalesByCustomer),
    saleController.getSalesByCustomer
  );

router
  .route('/customer/:customerId/export')
  .get(
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.READ),
    validate(saleValidation.exportSalesByCustomer),
    saleController.exportSalesByCustomer
  );

router
  .route('/:saleId')
  .get(
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.READ),
    validate(saleValidation.getSaleDetail),
    saleController.getSaleDetail
  )
  .put(
    (req, res, next) => {
      upload.array('attachments', 5)(req, res, (err) => {
        if (err) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
              message: 'File terlalu besar. Maksimal 5MB per file.',
            });
          }
          if (err.code === 'LIMIT_FILE_COUNT') {
            return res.status(400).json({
              message: 'Terlalu banyak file. Maksimal 5 file.',
            });
          }
          if (err.field) {
            return res.status(400).json({
              message: `Field "${err.field}" tidak dikenali. Gunakan "attachments".`,
            });
          }
          return res.status(400).json({
            message: err.message,
          });
        }
        next();
      });
    },
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.UPDATE),
    validate(saleValidation.updateSale),
    saleController.updateSale
  )
  .delete(
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.DELETE),
    validate(saleValidation.deleteSale),
    saleController.deleteSale
  );

router
  .route('/:saleId/print')
  .get(
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.READ),
    validate(saleValidation.printSalePdf),
    saleController.printSalePdf
  );
router.get(
  '/:saleId/export/:format',
  auth(),
  menuAccess(MENU.SALES, ACCESS_METHOD.READ),
  exportDocument(
    'invoice',
    async (id, req) => {
      const doc = await saleService.getSaleById(id, req.site.id);
      return doc.toJSON();
    },
    'saleId'
  )
);

router
  .route('/:saleId/invoice-link')
  .post(
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.CREATE),
    validate(saleValidation.generateInvoiceLink),
    saleController.generateInvoiceLink
  );

router
  .route('/:saleId/send')
  .post(auth(), menuAccess(MENU.SALES, ACCESS_METHOD.UPDATE), validate(saleValidation.sendSale), saleController.sendSale);

router
  .route('/:saleId/reminder')
  .post(
    auth(),
    menuAccess(MENU.SALES, ACCESS_METHOD.UPDATE),
    validate(saleValidation.sendInvoiceReminder),
    saleController.sendInvoiceReminder
  );

router
  .route('/:saleId/void')
  .put(auth(), menuAccess(MENU.SALES, ACCESS_METHOD.UPDATE), validate(saleValidation.voidSale), saleController.voidSale);

module.exports = router;
