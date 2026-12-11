const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./department.service');

const createDepartment = catchAsync(async (req, res) => {
  const doc = await service.createDepartment(req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.CREATED, 'Departemen berhasil dibuat', doc);
});

const getDepartments = catchAsync(async (req, res) => {
  const result = await service.getDepartments(req.site.id, req.query);
  return ApiResponse.success(res, httpStatus.OK, 'Daftar departemen', result);
});

const getDepartment = catchAsync(async (req, res) => {
  const doc = await service.getDepartmentById(req.params.departmentId, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Detail departemen', doc);
});

const updateDepartment = catchAsync(async (req, res) => {
  const doc = await service.updateDepartment(req.params.departmentId, req.body, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Departemen berhasil diubah', doc);
});

const deleteDepartment = catchAsync(async (req, res) => {
  await service.deleteDepartment(req.params.departmentId, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Departemen berhasil dihapus');
});

module.exports = { createDepartment, getDepartments, getDepartment, updateDepartment, deleteDepartment };
