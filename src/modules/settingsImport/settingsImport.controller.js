const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./settingsImport.service');

/** Bind settings import handlers to a resource; authenticated request supplies site and actor. */
module.exports = (kind) => ({
  template: catchAsync(async (req, res) => {
    const { buffer, filename } = await service.getTemplate(kind, req.site.id);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    return res.send(buffer);
  }),
  preview: catchAsync(async (req, res) =>
    ApiResponse.success(res, 200, 'Pratinjau impor', await service.previewImport(kind, req.file, req.site.id, req.user.id))
  ),
  commit: catchAsync(async (req, res) =>
    ApiResponse.success(
      res,
      201,
      'Impor berhasil',
      await service.commitImport(kind, req.file, req.site.id, req.user.id, req.body.previewToken)
    )
  ),
});
