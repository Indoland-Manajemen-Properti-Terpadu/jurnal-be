const catchAsync = require('../../utils/catchAsync');
const ApiError = require('../../utils/ApiError');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./openingBalance.importService');

const siteOf = (req) => {
  const site = req.site && (req.site.id || req.site._id || req.site);
  if (!site) throw new ApiError(400, 'Site ID is required');
  return String(site);
};
module.exports.template = catchAsync(async (req, res) => {
  const buffer = await service.getTemplateBuffer(siteOf(req), req.method === 'POST' ? req.body.balances : undefined);
  res.setHeader('Content-Disposition', 'attachment; filename="template-impor-saldo-awal.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  return res.send(buffer);
});
module.exports.preview = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    200,
    'Pratinjau isian saldo awal',
    await service.previewImport(req.file, siteOf(req), req.user.id)
  )
);
module.exports.apply = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    200,
    'Isian saldo awal siap dimasukkan ke halaman, belum disimpan',
    await service.applyImport(req.file, siteOf(req), req.user.id, req.body.previewToken)
  )
);
