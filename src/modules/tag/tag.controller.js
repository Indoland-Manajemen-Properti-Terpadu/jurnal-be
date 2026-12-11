const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const tagService = require('./tag.service');

module.exports.createTag = catchAsync(async (req, res) => {
  const payload = { ...req.body, site: req.site.id };
  const tag = await tagService.createTag(payload);
  return ApiResponse.success(res, httpStatus.CREATED, 'Tag created successfully', tag);
});

module.exports.getTags = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || req.site.id;
  const { page, limit, search, sortBy, sortOrder } = req.query;
  const result = await tagService.getTags(siteId, {
    page: parseInt(page, 10),
    limit: parseInt(limit, 10),
    search,
    sortBy,
    sortOrder,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Get tags success', result);
});

module.exports.getTagDetail = catchAsync(async (req, res) => {
  const tag = await tagService.getTagById(req.params.tagId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get tag detail success', tag);
});

module.exports.updateTag = catchAsync(async (req, res) => {
  const tag = await tagService.updateTagById(req.params.tagId, req.body, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Tag updated successfully', tag);
});

module.exports.deleteTag = catchAsync(async (req, res) => {
  await tagService.deleteTagById(req.params.tagId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Tag deleted successfully');
});
