const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const paymentTermService = require('./paymentTerm.service');

const userIdOf = (req) => (req.user && (req.user.id || req.user._id)) || null;

module.exports.createPaymentTerm = catchAsync(async (req, res) => {
  const payload = { ...req.body, site: req.site.id };
  const paymentTerm = await paymentTermService.createPaymentTerm(payload, userIdOf(req));
  return ApiResponse.success(res, httpStatus.CREATED, 'Payment term created successfully', paymentTerm);
});

module.exports.getPaymentTerms = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const { page, limit, q, search, appliesTo, isActive, sortBy, sortOrder } = req.query;
  const result = await paymentTermService.getPaymentTerms(siteId, {
    page: parseInt(page, 10),
    limit: parseInt(limit, 10),
    q,
    search,
    appliesTo,
    isActive,
    sortBy,
    sortOrder,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Get payment terms success', result);
});

module.exports.getPaymentTermOptions = catchAsync(async (req, res) => {
  const options = await paymentTermService.getPaymentTermOptions(req.site.id, req.query.appliesTo, req.query.context);
  return ApiResponse.success(res, httpStatus.OK, 'Get payment term options success', options);
});

module.exports.getPaymentTermDetail = catchAsync(async (req, res) => {
  const paymentTerm = await paymentTermService.getPaymentTermById(req.params.paymentTermId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get payment term detail success', paymentTerm);
});

module.exports.updatePaymentTerm = catchAsync(async (req, res) => {
  const paymentTerm = await paymentTermService.updatePaymentTermById(
    req.params.paymentTermId,
    req.body,
    req.site.id,
    userIdOf(req)
  );
  return ApiResponse.success(res, httpStatus.OK, 'Payment term updated successfully', paymentTerm);
});

module.exports.updatePaymentTermStatus = catchAsync(async (req, res) => {
  const paymentTerm = await paymentTermService.setPaymentTermStatus(
    req.params.paymentTermId,
    req.body.isActive,
    req.site.id,
    userIdOf(req)
  );
  return ApiResponse.success(res, httpStatus.OK, 'Payment term status updated successfully', paymentTerm);
});

module.exports.deletePaymentTerm = catchAsync(async (req, res) => {
  await paymentTermService.deletePaymentTermById(req.params.paymentTermId, req.site.id, userIdOf(req));
  return ApiResponse.success(res, httpStatus.OK, 'Payment term deleted successfully');
});
