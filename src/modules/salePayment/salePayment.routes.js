const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { upload } = require('../../utils/multer');
const salePaymentController = require('./salePayment.controller');
const salePaymentValidation = require('./salePayment.validations');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.SALES, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.SALES, ACCESS_METHOD.READ), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.SALES, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router
  .route('/')
  .post(
    accessMiddleware(
      upload.array('attachments', 5),
      validate(salePaymentValidation.createSalePayment),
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
  .route('/by-sale/:saleId')
  .get(accessMiddleware(validate(salePaymentValidation.getPaymentsBySale), salePaymentController.getPaymentsBySale).read);

router
  .route('/:paymentId')
  .get(
    accessMiddleware(validate(salePaymentValidation.getSalePaymentDetail), salePaymentController.getSalePaymentDetail).read
  )
  .delete(
    accessMiddleware(validate(salePaymentValidation.deleteSalePayment), salePaymentController.deleteSalePayment).delete
  );

router
  .route('/:paymentId/journal')
  .get(
    accessMiddleware(validate(salePaymentValidation.getSalePaymentJournal), salePaymentController.getSalePaymentJournal).read
  );

router
  .route('/:paymentId/receipt')
  .get(accessMiddleware(validate(salePaymentValidation.printReceipt), salePaymentController.printReceipt).read);

module.exports = router;
