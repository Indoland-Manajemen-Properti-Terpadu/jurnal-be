const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./purchaseBill.expenseImport.service');

module.exports.template = catchAsync(async (req, res) => {
  const buffer = await service.getTemplateBuffer(req.site.id);
  res.setHeader('Content-Disposition', 'attachment; filename="template-impor-biaya.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  return res.send(buffer);
});
module.exports.preview = catchAsync(async (req, res) =>
  ApiResponse.success(res, 200, 'Pratinjau impor biaya', await service.previewImport(req.file, req.site.id, req.user))
);
module.exports.commit = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    201,
    'Draf biaya berhasil diimpor',
    await service.commitImport(req.file, req.site.id, req.user, req.body.previewToken)
  )
);
