/* eslint-disable camelcase */
const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const paymentMethodService = require('./paymentMethod.service');

module.exports.createPaymentMethod = catchAsync(async (req, res) => {
  const payload = { ...req.body, site: req.site.id };
  const pm = await paymentMethodService.createPaymentMethod(payload);
  return ApiResponse.success(res, httpStatus.CREATED, 'Payment method created successfully', pm);
});

module.exports.getPaymentMethods = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const { page, limit, search, external_id, sortBy, sortOrder } = req.query;
  const result = await paymentMethodService.getPaymentMethods(siteId, {
    page: parseInt(page, 10),
    limit: parseInt(limit, 10),
    search,
    external_id,
    sortBy,
    sortOrder,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Get payment methods success', result);
});

module.exports.getPaymentMethodDetail = catchAsync(async (req, res) => {
  const pm = await paymentMethodService.getPaymentMethodById(req.params.paymentMethodId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get payment method detail success', pm);
});

module.exports.updatePaymentMethod = catchAsync(async (req, res) => {
  const pm = await paymentMethodService.updatePaymentMethodById(req.params.paymentMethodId, req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Payment method updated successfully', pm);
});

module.exports.deletePaymentMethod = catchAsync(async (req, res) => {
  await paymentMethodService.deletePaymentMethodById(req.params.paymentMethodId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Payment method deleted successfully');
});

module.exports.seedPaymentMethods = catchAsync(async (req, res) => {
  // eslint-disable-next-line global-require
  const { siteService } = require('../../services');
  await siteService.createDefaultPaymentMethods(req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Default payment methods seeded successfully', null);
});
