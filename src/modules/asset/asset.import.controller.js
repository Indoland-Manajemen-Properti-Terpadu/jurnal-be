const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiError = require('../../utils/ApiError');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./asset.import.service');

const siteOf = (req) => {
  const site = req.site && (req.site.id || req.site._id || req.site);
  if (!site) throw new ApiError(httpStatus.BAD_REQUEST, 'Site ID is required');
  return String(site);
};

module.exports.template = catchAsync(async (req, res) => {
  const buffer = await service.getTemplateBuffer(siteOf(req));
  res.setHeader('Content-Disposition', 'attachment; filename="template-impor-aset-tetap.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  return res.send(buffer);
});

module.exports.preview = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.OK,
    'Pratinjau impor aset tetap',
    await service.previewImport(req.file, siteOf(req), req.user.id)
  )
);

module.exports.commit = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.CREATED,
    'Aset berhasil diimpor',
    await service.commitImport(req.file, siteOf(req), req.user.id, req.body.previewToken)
  )
);
