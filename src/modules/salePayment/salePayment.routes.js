const express = require('express');
const mongoose = require('mongoose');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { upload } = require('../../utils/multer');
const checkPeriodLock = require('../../middlewares/checkPeriodLock');
const { SalePayment } = require('./salePayment.model');
const { Sale } = require('../sale/sale.model');
const salePaymentController = require('./salePayment.controller');
const salePaymentValidation = require('./salePayment.validations');
const paymentLedger = require('./salePayment.ledger');
const { exportList } = require('../sale/saleList.export.controller');

const salePaymentService = require('./salePayment.service');
const saleService = require('../sale/sale.service');
const { exportDocument } = require('../sale/saleDocument.export.controller');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.SALES, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.SALES, ACCESS_METHOD.READ), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.SALES, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router.get(
  '/export/:format',
  ...accessMiddleware(
    validate(salePaymentValidation.getSalePayments),
    exportList('payments', paymentLedger.getPaymentLedger)
  ).read
);

// Pre-fetch middleware to set req.journalDate before period lock check on DELETE
const prefetchPaymentDate = async (req, _, next) => {
  try {
    const payment = await SalePayment.findOne({ _id: req.params.paymentId }).lean();
    if (payment) req.journalDate = payment.paymentDate;
    next();
  } catch (e) {
    next(e);
  }
};

// Pre-fetch middleware to set req.journalDate before period lock check on DELETE by externalId / saleId
const prefetchPaymentDateByExternalSaleId = async (req, _, next) => {
  try {
    const externalId = req.params.externalId || req.params.saleId;
    const siteId = req.site?.id || req.site?._id || req.site;
    if (!externalId || !siteId) return next();

    let query;
    if (mongoose.Types.ObjectId.isValid(externalId)) {
      query = { $or: [{ externalId }, { _id: externalId }], site: siteId };
    } else {
      query = { externalId, site: siteId };
    }

    const sale = await Sale.findOne(query).select('_id').lean();
    if (sale) {
      const payment = await SalePayment.findOne({ sale: sale._id, site: siteId })
        .sort({ paymentDate: -1, createdAt: -1 })
        .lean();
      if (payment) req.journalDate = payment.paymentDate;
    }
    next();
  } catch (e) {
    next(e);
  }
};

router
  .route('/')
  .post(
    accessMiddleware(
      upload.array('attachments', 5),
      validate(salePaymentValidation.createSalePayment),
      checkPeriodLock,
      salePaymentController.createSalePayment
    ).create
  )
  .get(accessMiddleware(validate(salePaymentValidation.getSalePayments), salePaymentController.getSalePayments).read);

router
  .route('/external')
  .post(
    accessMiddleware(
      upload.array('attachments', 5),
      validate(salePaymentValidation.createSalePayment),
      salePaymentController.createExternalSalePayment
    ).create
  );

router
  .route('/external/allocate')
  .post(
    accessMiddleware(
      validate(salePaymentValidation.createSaleAllocationPayment),
      salePaymentController.createExternalSaleAllocationPayment
    ).create
  );

router
  .route('/external/:externalId')
  .delete(
    accessMiddleware(
      validate(salePaymentValidation.deletePaymentByExternalSaleId),
      prefetchPaymentDateByExternalSaleId,
      checkPeriodLock,
      salePaymentController.deleteLatestPaymentByExternalSaleId
    ).delete
  );

// before `/:paymentId`, or "summary" would be read as a payment id
router.route('/summary').get(accessMiddleware(salePaymentController.getSalePaymentSummary).read);
router
  .route('/ledger')
  .get(accessMiddleware(validate(salePaymentValidation.getSalePayments), salePaymentController.getPaymentLedger).read);

router
  .route('/by-sale/:saleId')
  .get(accessMiddleware(validate(salePaymentValidation.getPaymentsBySale), salePaymentController.getPaymentsBySale).read)
  .delete(
    accessMiddleware(
      validate(salePaymentValidation.deletePaymentBySale),
      prefetchPaymentDateByExternalSaleId,
      checkPeriodLock,
      salePaymentController.deleteLatestPaymentByExternalSaleId
    ).delete
  );

router
  .route('/:paymentId')
  .get(
    accessMiddleware(validate(salePaymentValidation.getSalePaymentDetail), salePaymentController.getSalePaymentDetail).read
  )
  .delete(
    accessMiddleware(
      validate(salePaymentValidation.deleteSalePayment),
      prefetchPaymentDate,
      checkPeriodLock,
      salePaymentController.deleteSalePayment
    ).delete
  );

router
  .route('/:paymentId/journal')
  .get(
    accessMiddleware(validate(salePaymentValidation.getSalePaymentJournal), salePaymentController.getSalePaymentJournal).read
  );

router
  .route('/:paymentId/receipt')
  .get(accessMiddleware(validate(salePaymentValidation.printReceipt), salePaymentController.printReceipt).read);

router.get(
  '/:paymentId/export/:format',
  ...accessMiddleware(
    exportDocument(
      'payment',
      async (id, req) => {
        const payment = await salePaymentService.getSalePaymentById(id, req.site.id);
        const sale = await saleService.getSaleById(payment.sale._id || payment.sale, req.site.id);
        return { ...payment.toJSON(), sale: sale.toJSON() };
      },
      'paymentId'
    )
  ).read
);

module.exports = router;
