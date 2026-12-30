const httpStatus = require('http-status');
const { getReportCompany } = require('../../utils/reportCompany');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const ApiError = require('../../utils/ApiError');
const service = require('./budget.service');
const exporter = require('./budget.export');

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
  ApiResponse.success(
    res,
    httpStatus.OK,
    'Anggaran berhasil diambil',
    await service.get(req.site.id, req.params.year, req.user, req.query)
  )
);
module.exports.evidence = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.OK,
    'Rincian realisasi anggaran berhasil diambil',
    await service.evidence(req.site.id, Number(req.params.year), req.query.account, Number(req.query.month), req.query)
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
    await service.update(req.site.id, req.user, req.params.year, req.body)
  )
);
module.exports.submit = catchAsync(async (req, res) =>
  ApiResponse.success(res, httpStatus.OK, 'Anggaran diajukan', await service.submit(req.site.id, req.user, req.params.year))
);
module.exports.approve = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.OK,
    'Persetujuan dicatat',
    await service.decide(req.site.id, req.user, req.params.year, 'approve', req.body.note)
  )
);
module.exports.reject = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.OK,
    'Anggaran ditolak',
    await service.decide(req.site.id, req.user, req.params.year, 'reject', req.body.reason)
  )
);
module.exports.export = catchAsync(async (req, res) => {
  const report = await service.get(req.site.id, req.params.year, req.user, req.query);
  if (!report.approvedVersion && report.status !== 'APPROVED')
    throw new ApiError(httpStatus.BAD_REQUEST, 'Belum ada anggaran berlaku');
  if (report.approvedVersion) report.name = report.approvedVersion.name;
  const { mode, month } = req.query;
  if (mode === 'month') report.rows = report.rows.filter((row) => row.month === Number(month));
  if (mode === 'ytd') report.rows = report.rows.filter((row) => row.month <= Number(month));
  const { format } = req.params;
  let output;
  if (format === 'pdf') output = await exporter.toPdf(report, await getReportCompany(req.site));
  else if (format === 'xlsx') output = await exporter.toXlsx(report);
  else output = exporter.toCsv(report);
  const types = {
    pdf: 'application/pdf',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    csv: 'text/csv; charset=utf-8',
  };
  res.setHeader('Content-Type', types[format]);
  res.setHeader('Content-Disposition', `attachment; filename="anggaran-${report.year}-${mode}.${format}"`);
  return res.send(output);
});
