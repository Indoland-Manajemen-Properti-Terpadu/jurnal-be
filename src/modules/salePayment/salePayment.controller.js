const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const salePaymentService = require('./salePayment.service');
const paymentLedger = require('./salePayment.ledger');
const { API_ACTOR } = require('../../constant/actor');

module.exports.createSalePayment = catchAsync(async (req, res) => {
  const payload = {
    ...req.body,
    site: req.site.id,
    attachments: req.files || [],
    isApiToken: req.user?.isApiToken,
  };
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  const payment = await salePaymentService.createSalePayment(payload, performedBy);
  return ApiResponse.success(res, httpStatus.CREATED, 'Sale payment created successfully', payment);
});

module.exports.createExternalSalePayment = catchAsync(async (req, res) => {
  const payload = { ...req.body, site: req.site.id, attachments: req.files || [] };
  const pendingChange = await salePaymentService.createExternalSalePayment(payload);
  return ApiResponse.success(
    res,
    httpStatus.CREATED,
    'Sale payment request submitted successfully as pending change',
    pendingChange
  );
});

module.exports.createExternalSaleAllocationPayment = catchAsync(async (req, res) => {
  const payload = { ...req.body, site: req.site.id };
  const pendingChange = await salePaymentService.createExternalSaleAllocationPayment(payload);
  return ApiResponse.success(
    res,
    httpStatus.CREATED,
    'Sale payment allocation request submitted successfully as pending change',
    pendingChange
  );
});

module.exports.getSalePayments = catchAsync(async (req, res) => {
  const result = await salePaymentService.getSalePayments(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get sale payments success', result);
});

module.exports.getPaymentLedger = catchAsync(async (req, res) => {
  const result = await paymentLedger.getPaymentLedger(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get sale payment ledger success', result);
});

module.exports.getSalePaymentSummary = catchAsync(async (req, res) => {
  const summary = await salePaymentService.getSalePaymentSummary(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get sale payment summary success', summary);
});

module.exports.getPaymentsBySale = catchAsync(async (req, res) => {
  const payments = await salePaymentService.getPaymentsBySale(req.params.saleId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get sale payments success', payments);
});

module.exports.getSalePaymentDetail = catchAsync(async (req, res) => {
  const payment = await salePaymentService.getSalePaymentById(req.params.paymentId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get sale payment detail success', payment);
});

module.exports.getSalePaymentJournal = catchAsync(async (req, res) => {
  const journal = await salePaymentService.getSalePaymentJournal(req.params.paymentId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get sale payment journal success', journal);
});

module.exports.deleteSalePayment = catchAsync(async (req, res) => {
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  await salePaymentService.deleteSalePayment(req.params.paymentId, req.site.id, performedBy, req.body.reason);
  return ApiResponse.success(res, httpStatus.OK, 'Sale payment deleted successfully');
});

module.exports.deleteLatestPaymentByExternalSaleId = catchAsync(async (req, res) => {
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  const externalId = req.params.externalId || req.params.saleId;
  const payment = await salePaymentService.deleteLatestPaymentByExternalSaleId(externalId, req.site.id, performedBy);
  return ApiResponse.success(res, httpStatus.OK, 'Sale payment deleted successfully', payment);
});

module.exports.printReceipt = catchAsync(async (req, res) => {
  const buffer = await salePaymentService.printReceiptToPdf(req.params.paymentId, req.site.id);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename=receipt-${req.params.paymentId}.pdf`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});
