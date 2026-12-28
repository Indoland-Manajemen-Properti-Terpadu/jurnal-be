const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./saleImport.service');
const { definition } = require('./saleImport.columns');

module.exports.template = catchAsync(async (req, res) => {
  const buffer = await service.getTemplateBuffer(req.site.id);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${definition.filename}"`);
  return res.send(buffer);
});
module.exports.preview = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.OK,
    'Pratinjau impor faktur',
    await service.previewImport(req.file, req.site.id, req.user.id)
  )
);
module.exports.commit = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.CREATED,
    'Faktur berhasil diimpor',
    await service.commitImport(req.file, req.site.id, req.user.id, req.body.previewToken)
  )
);
