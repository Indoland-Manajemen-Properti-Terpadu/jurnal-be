const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./budget.service');

module.exports.accounts = catchAsync(async (req, res) =>
  ApiResponse.success(res, httpStatus.OK, 'Daftar akun anggaran berhasil diambil', await service.accounts(req.site.id))
);

module.exports.list = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.OK,
    'Daftar anggaran berhasil diambil',
    await service.list(req.site.id, req.query.year)
  )
);
module.exports.get = catchAsync(async (req, res) =>
  ApiResponse.success(res, httpStatus.OK, 'Anggaran berhasil diambil', await service.get(req.site.id, req.params.year))
);
module.exports.evidence = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.OK,
    'Rincian realisasi anggaran berhasil diambil',
    await service.evidence(req.site.id, Number(req.params.year), req.query.account, Number(req.query.month))
  )
);
module.exports.create = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.CREATED,
    'Anggaran berhasil dibuat',
    await service.create(req.site.id, req.user.id, req.body)
  )
);
module.exports.update = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.OK,
    'Anggaran berhasil direvisi',
    await service.update(req.site.id, req.user.id, req.params.year, req.body)
  )
);
