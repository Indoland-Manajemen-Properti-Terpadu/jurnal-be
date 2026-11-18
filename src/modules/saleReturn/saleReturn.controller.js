const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./saleReturn.service');

module.exports.createSaleReturn = catchAsync(async (req, res) => {
  const doc = await service.createSaleReturn(req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Retur penjualan berhasil dibuat', doc);
});

module.exports.getSaleReturns = catchAsync(async (req, res) => {
  const result = await service.getSaleReturns(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar retur penjualan berhasil diambil', result);
});

module.exports.getSaleReturn = catchAsync(async (req, res) => {
  const doc = await service.getSaleReturnDetail(req.params.returnId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Detail retur penjualan berhasil diambil', doc);
});

module.exports.updateSaleReturn = catchAsync(async (req, res) => {
  const doc = await service.updateSaleReturn(req.params.returnId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Retur penjualan berhasil diubah', doc);
});

module.exports.postSaleReturn = catchAsync(async (req, res) => {
  const doc = await service.postSaleReturn(req.params.returnId, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Retur penjualan berhasil diterbitkan dan dijurnal', doc);
});

module.exports.voidSaleReturn = catchAsync(async (req, res) => {
  const doc = await service.voidSaleReturn(req.params.returnId, req.body.reason, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Retur penjualan berhasil dibatalkan', doc);
});
