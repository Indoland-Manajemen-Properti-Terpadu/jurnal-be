const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const ApiError = require('../../utils/ApiError');
const assetService = require('./asset.service');

module.exports.syncAssets = catchAsync(async (req, res) => {
  if (!req.site || !req.site.id) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Site ID is required (header x-site-id or query siteId)');
  }
  const result = await assetService.syncAssets(req.site.id, req.body.assets, req.body.full);
  return ApiResponse.success(res, httpStatus.OK, 'Assets synced successfully', result);
});

module.exports.getAssets = catchAsync(async (req, res) => {
  const result = await assetService.getAssets(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Get assets success', result);
});

module.exports.getSummary = catchAsync(async (req, res) => {
  const result = await assetService.getSummary(req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get asset summary success', result);
});

module.exports.getAssetDetail = catchAsync(async (req, res) => {
  const asset = await assetService.getAssetById(req.params.assetId, req.site.id);
  // `deletion` tells the screen whether the delete button applies (the reason is shown when it does not)
  const deletion = await assetService.getDeletionStatus(asset);
  // depreciation that is due but not booked yet (the book value falls when it is booked)
  const depreciationDue = assetService.getDepreciationDue(asset);
  const accountIssues = (await assetService.getAccountIssues(req.site.id, [asset])).get(String(asset._id)) || [];
  return ApiResponse.success(res, httpStatus.OK, 'Get asset detail success', {
    ...asset.toJSON(),
    deletion,
    depreciationDue,
    accountIssues,
  });
});

module.exports.getAssetSchedule = catchAsync(async (req, res) => {
  const schedule = await assetService.getAssetSchedule(req.params.assetId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get asset schedule success', schedule);
});

module.exports.activateAsset = catchAsync(async (req, res) => {
  const asset = await assetService.activateAsset(req.site.id, req.params.assetId, req.body, req.user && req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Aset berhasil diaktifkan', asset);
});

module.exports.getAssetJournals = catchAsync(async (req, res) => {
  const journals = await assetService.getAssetJournals(req.site.id, req.params.assetId);
  return ApiResponse.success(res, httpStatus.OK, 'Get asset journals success', journals);
});

// shortcut: the links use the request host, so it must be the address proapps reaches this app at; add a config value if it differs
module.exports.uploadPhotos = catchAsync(async (req, res) => {
  const origin = `${req.protocol}://${req.get('host')}`;
  const urls = (req.files || []).map((file) => `${origin}/uploads/${file.filename}`);
  if (urls.length === 0) throw new ApiError(httpStatus.BAD_REQUEST, 'Pilih minimal satu foto');
  return ApiResponse.success(res, httpStatus.CREATED, 'Foto berhasil diunggah', { urls });
});

module.exports.createAsset = catchAsync(async (req, res) => {
  const asset = await assetService.createAsset(req.site.id, req.body, req.user && req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Aset berhasil dibuat', asset);
});

module.exports.updateAsset = catchAsync(async (req, res) => {
  const asset = await assetService.updateAsset(req.site.id, req.params.assetId, req.body, req.user && req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Aset berhasil diperbarui', asset);
});

module.exports.deleteAsset = catchAsync(async (req, res) => {
  const asset = await assetService.deleteAsset(req.site.id, req.params.assetId, req.body, req.user && req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Aset berhasil dihapus', asset);
});

module.exports.deleteAssetByExternalId = catchAsync(async (req, res) => {
  const asset = await assetService.getAssetByExternalId(req.params.externalId, req.site.id);
  await assetService.deleteAsset(req.site.id, asset.id, req.body, null, { byProapps: true });
  return ApiResponse.success(res, httpStatus.OK, 'Aset berhasil dihapus');
});

module.exports.runDepreciation = catchAsync(async (req, res) => {
  const result = await assetService.postDepreciation(req.site.id, req.body, req.user && req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Penyusutan dibukukan', result);
});

module.exports.getDisposalPreview = catchAsync(async (req, res) => {
  const preview = await assetService.getDisposalPreview(req.site.id, req.params.assetId, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Perkiraan pelepasan aset', preview);
});

// every release needs an approved berita acara: it is made with POST /v1/asset-reports and books the journal when approved
module.exports.disposeAsset = catchAsync(async () => {
  throw new ApiError(
    httpStatus.BAD_REQUEST,
    'Pelepasan aset harus lewat berita acara. Buat berita acara di menu Berita Acara Aset, lalu minta persetujuan'
  );
});
