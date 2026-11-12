const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const warehouseService = require('./warehouse.service');

module.exports.createWarehouse = catchAsync(async (req, res) => {
  const doc = await warehouseService.createWarehouse(req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Gudang berhasil dibuat', doc);
});

module.exports.getWarehouses = catchAsync(async (req, res) => {
  const result = await warehouseService.getWarehouses(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar gudang', result);
});

module.exports.getWarehouse = catchAsync(async (req, res) => {
  const doc = await warehouseService.getWarehouseById(req.params.warehouseId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Detail gudang', doc);
});

module.exports.updateWarehouse = catchAsync(async (req, res) => {
  const doc = await warehouseService.updateWarehouse(req.params.warehouseId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Gudang berhasil diubah', doc);
});

module.exports.deleteWarehouse = catchAsync(async (req, res) => {
  const doc = await warehouseService.deleteWarehouse(req.params.warehouseId, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Gudang berhasil dihapus', doc);
});
