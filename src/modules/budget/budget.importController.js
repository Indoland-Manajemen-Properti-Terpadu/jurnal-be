const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./budget.importService');

module.exports.template = catchAsync(async (req, res) => {
  const output = await service.getTemplateBuffer(
    req.site.id,
    req.user,
    req.params.year,
    req.method === 'POST' ? req.body : undefined
  );
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="template-impor-anggaran-${req.params.year}.xlsx"`);
  return res.send(output);
});
module.exports.preview = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    200,
    'Pratinjau isian anggaran',
    await service.previewImport(req.file, req.site.id, req.user, req.params.year, req.body.revision)
  )
);
module.exports.apply = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    200,
    'Angka siap dimasukkan ke halaman, belum disimpan',
    await service.applyImport(req.file, req.site.id, req.user, req.params.year, req.body.revision, req.body.previewToken)
  )
);
