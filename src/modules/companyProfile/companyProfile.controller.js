const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./companyProfile.service');

const getCompanyProfile = catchAsync(async (req, res) => {
  const profile = await service.getCompanyProfile(req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Profil perusahaan', profile);
});

const updateCompanyProfile = catchAsync(async (req, res) => {
  const profile = await service.updateCompanyProfile(req.site.id, req.body, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Profil perusahaan berhasil disimpan', profile);
});

const uploadLogo = catchAsync(async (req, res) => {
  const profile = await service.uploadLogo(req.site.id, req.file, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Logo perusahaan berhasil diunggah', profile);
});

module.exports = { getCompanyProfile, updateCompanyProfile, uploadLogo };
