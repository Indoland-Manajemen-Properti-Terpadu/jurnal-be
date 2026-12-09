const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const queryService = require('./stock.query.service');
const transferService = require('./stockTransfer.service');
const { buildStockWorkbook } = require('./stock.export');
const { assertCanSeeStockValue } = require('./stock.values.guard');

const ok = (res, message, data) => ApiResponse.success(res, httpStatus.OK, message, data);

module.exports.getBalances = catchAsync(async (req, res) =>
  ok(res, 'Saldo stok', await queryService.getBalances(req.site.id, req.query))
);

module.exports.getMovements = catchAsync(async (req, res) =>
  ok(res, 'Riwayat mutasi stok', await queryService.getMovements(req.site.id, req.query))
);

module.exports.getStockCard = catchAsync(async (req, res) =>
  ok(res, 'Kartu stok', await queryService.getStockCard(req.site.id, req.query))
);

module.exports.getAvailableStock = catchAsync(async (req, res) =>
  ok(res, 'Stok tersedia', await queryService.getAvailableStock(req.site.id, req.query.warehouse, req.query.date))
);

module.exports.exportStock = catchAsync(async (req, res) => {
  assertCanSeeStockValue(req.user);
  const { buffer, filename } = await buildStockWorkbook(req.site.id, req.query);
  res.set({
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename=${filename}`,
    'Content-Length': buffer.length,
  });
  return res.send(buffer);
});

module.exports.createTransfer = catchAsync(async (req, res) => {
  const doc = await transferService.createTransfer(req.body, req.site.id, req.user.id);
  return ApiResponse.success(
    res,
    httpStatus.CREATED,
    'Pindah barang diajukan, menunggu persetujuan',
    await transferService.getTransferDetail(doc.id, req.site.id, req.user)
  );
});

module.exports.getTransfers = catchAsync(async (req, res) =>
  ok(res, 'Daftar pindah barang', await transferService.getTransfers(req.site.id, req.query, req.user))
);

module.exports.getTransfer = catchAsync(async (req, res) =>
  ok(res, 'Detail pindah barang', await transferService.getTransferDetail(req.params.transferId, req.site.id, req.user))
);

module.exports.voidTransfer = catchAsync(async (req, res) => {
  await transferService.voidTransfer(req.params.transferId, req.body.reason, req.site.id, req.user.id);
  return ok(
    res,
    'Pindah barang dibatalkan',
    await transferService.getTransferDetail(req.params.transferId, req.site.id, req.user)
  );
});

module.exports.approveTransfer = catchAsync(async (req, res) => {
  const doc = await transferService.approveTransfer(req.params.transferId, req.body.note, req.site.id, req.user);
  const message = doc.status === 'POSTED' ? 'Pindah barang disetujui, stok dipindahkan' : 'Persetujuan dicatat';
  return ok(res, message, await transferService.getTransferDetail(req.params.transferId, req.site.id, req.user));
});

module.exports.rejectTransfer = catchAsync(async (req, res) => {
  await transferService.rejectTransfer(req.params.transferId, req.body.reason, req.site.id, req.user);
  return ok(
    res,
    'Pindah barang ditolak',
    await transferService.getTransferDetail(req.params.transferId, req.site.id, req.user)
  );
});
