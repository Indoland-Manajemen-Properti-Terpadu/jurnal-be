const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const ApiError = require('../../utils/ApiError');
const service = require('./productImport.service');
const { DEFINITIONS } = require('./productImport.columns');

const siteOf = (req) => {
  const site = req.site && (req.site.id || req.site._id || req.site);
  if (!site) throw new ApiError(400, 'Site ID is required');
  return String(site);
};

/** Handlers for each product master-data import, using only the authenticated request site and actor. */
module.exports = (kind) => ({
  template: catchAsync(async (req, res) => {
    const buffer = await service.getTemplateBuffer(kind, siteOf(req));
    res.setHeader('Content-Disposition', `attachment; filename="${DEFINITIONS[kind].filename}"`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    return res.send(buffer);
  }),
  preview: catchAsync(async (req, res) =>
    ApiResponse.success(
      res,
      httpStatus.OK,
      'Pratinjau import',
      await service.previewImport(kind, req.file, siteOf(req), req.user.id)
    )
  ),
  commit: catchAsync(async (req, res) =>
    ApiResponse.success(
      res,
      httpStatus.CREATED,
      'Import berhasil',
      await service.commitImport(kind, req.file, siteOf(req), req.user.id, req.body.previewToken)
    )
  ),
});
