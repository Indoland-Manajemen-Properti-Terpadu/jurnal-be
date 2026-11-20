const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const warehouseService = require('./warehouse.service');

const ok = (res, message, data) => ApiResponse.success(res, httpStatus.OK, message, data);

module.exports.createWarehouse = catchAsync(async (req, res) => {
  const doc = await warehouseService.createWarehouse(req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Gudang berhasil dibuat', doc);
});

module.exports.getWarehouses = catchAsync(async (req, res) =>
  ok(res, 'Daftar gudang', await warehouseService.getWarehouses(req.site.id, req.query))
);

module.exports.getWarehouseOptions = catchAsync(async (req, res) =>
  ok(res, 'Pilihan gudang', await warehouseService.getWarehouseOptions(req.site.id))
);

module.exports.getPicOptions = catchAsync(async (req, res) =>
  ok(res, 'Pilihan penanggung jawab', await warehouseService.getPicOptions(req.site.id))
);

module.exports.getWarehouse = catchAsync(async (req, res) =>
  ok(res, 'Detail gudang', await warehouseService.getWarehouseDetail(req.params.warehouseId, req.site.id))
);

module.exports.getWarehouseStock = catchAsync(async (req, res) =>
  ok(res, 'Stok gudang', await warehouseService.getWarehouseStock(req.params.warehouseId, req.site.id))
);

module.exports.updateWarehouse = catchAsync(async (req, res) =>
  ok(
    res,
    'Gudang berhasil diubah',
    await warehouseService.updateWarehouse(req.params.warehouseId, req.body, req.site.id, req.user.id)
  )
);

module.exports.setDefaultWarehouse = catchAsync(async (req, res) =>
  ok(
    res,
    'Gudang utama diganti',
    await warehouseService.setDefaultWarehouse(req.params.warehouseId, req.site.id, req.user.id)
  )
);

module.exports.setWarehouseStatus = catchAsync(async (req, res) =>
  ok(
    res,
    'Status gudang diubah',
    await warehouseService.setWarehouseStatus(req.params.warehouseId, req.body.status, req.site.id, req.user.id)
  )
);

module.exports.setMinStock = catchAsync(async (req, res) =>
  ok(
    res,
    'Stok minimum disimpan',
    await warehouseService.setMinStock(req.params.warehouseId, req.body.items, req.site.id, req.user.id)
  )
);

module.exports.getAuditLog = catchAsync(async (req, res) =>
  ok(res, 'Riwayat perubahan gudang', await warehouseService.getAuditLog(req.params.warehouseId, req.site.id, req.query))
);

module.exports.deleteWarehouse = catchAsync(async (req, res) => {
  const doc = await warehouseService.deleteWarehouse(req.params.warehouseId, req.site.id, req.user.id);
  return ok(res, 'Gudang berhasil dihapus', doc);
});
