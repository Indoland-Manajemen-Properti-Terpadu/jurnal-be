const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const paymentTermService = require('./paymentTerm.service');

module.exports.createPaymentTerm = catchAsync(async (req, res) => {
  const payload = { ...req.body, site: req.site.id };
  const paymentTerm = await paymentTermService.createPaymentTerm(payload);
  return ApiResponse.success(res, httpStatus.CREATED, 'Payment term created successfully', paymentTerm);
});

module.exports.getPaymentTerms = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const { page, limit, search, sortBy, sortOrder } = req.query;
  const result = await paymentTermService.getPaymentTerms(siteId, {
    page: parseInt(page, 10),
    limit: parseInt(limit, 10),
    search,
    sortBy,
    sortOrder,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Get payment terms success', result);
});

module.exports.getPaymentTermDetail = catchAsync(async (req, res) => {
  const paymentTerm = await paymentTermService.getPaymentTermById(req.params.paymentTermId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get payment term detail success', paymentTerm);
});

module.exports.updatePaymentTerm = catchAsync(async (req, res) => {
  const paymentTerm = await paymentTermService.updatePaymentTermById(req.params.paymentTermId, req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Payment term updated successfully', paymentTerm);
});

module.exports.deletePaymentTerm = catchAsync(async (req, res) => {
  await paymentTermService.deletePaymentTermById(req.params.paymentTermId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Payment term deleted successfully');
});
