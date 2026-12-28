const catchAsync = require('../../utils/catchAsync');
const ApiError = require('../../utils/ApiError');
const ApiResponse = require('../../utils/ApiResponse');
const { upload, removeFile } = require('../../utils/multer');
const service = require('./purchaseRequest.import.service');
const { DEFINITION } = require('./purchaseRequest.import.columns');

const siteOf = (req) => {
  const site = req.site && (req.site.id || req.site._id || req.site);
  if (!site) throw new ApiError(400, 'Site ID is required');
  return String(site);
};

/** Convert upload errors into readable validation errors, after authentication and authorization. */
module.exports.upload = (req, res, next) =>
  upload.single('file')(req, res, (error) => {
    if (!error) return next();
    if (req.file?.path) removeFile(req.file.path);
    return next(
      new ApiError(
        400,
        error.code === 'LIMIT_FILE_SIZE' ? 'File terlalu besar. Maksimal 5 MB.' : 'Unggah satu file pada field file.'
      )
    );
  });

module.exports.template = catchAsync(async (req, res) => {
  const bytes = await service.getTemplateBuffer(siteOf(req));
  res.setHeader('Content-Disposition', `attachment; filename="${DEFINITION.filename}"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  return res.send(bytes);
});
module.exports.preview = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    200,
    'Pratinjau permintaan pembelian',
    await service.previewImport(req.file, siteOf(req), req.user)
  )
);
module.exports.commit = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    201,
    'Permintaan pembelian disimpan sebagai draf',
    await service.commitImport(req.file, siteOf(req), req.user, req.body.previewToken)
  )
);
