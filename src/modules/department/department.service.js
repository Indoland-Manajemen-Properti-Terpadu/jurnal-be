const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { Department } = require('./department.model');

/** Departments a site starts with (from the procurement flow); they can be renamed, deactivated or deleted. */
const DEFAULT_DEPARTMENTS = ['Engineering', 'Housekeeping', 'Security', 'Management', 'Keuangan'];

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SORTABLE = ['name', 'code', 'createdAt'];

/**
 * Give a site the default departments once: only when it never had one (deleted ones count), so a site that
 * removed them does not get them back.
 */
const ensureDefaults = async (site) => {
  const ever = await Department.collection.countDocuments({ site: new mongoose.Types.ObjectId(String(site)) });
  if (ever > 0) return;
  await Department.insertMany(DEFAULT_DEPARTMENTS.map((name) => ({ site, name })));
  logger.info('Departemen default dibuat', { site: String(site) });
};

/** The name must be unique among the site's departments (case insensitive). */
const assertUniqueName = async (site, name, exceptId) => {
  const filter = { site, name: { $regex: `^${escapeRegex(name.trim())}$`, $options: 'i' } };
  if (exceptId) filter._id = { $ne: exceptId };
  if (await Department.findOne(filter)) throw new ApiError(httpStatus.BAD_REQUEST, 'Nama departemen sudah dipakai');
};

const getDepartmentById = async (id, site) => {
  const doc = await Department.findOne({ _id: id, site });
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Departemen tidak ditemukan');
  return doc;
};

/**
 * A department that is active and belongs to the site (for a purchase request).
 * @throws {ApiError} 400
 */
const assertUsable = async (id, site) => {
  const doc = await Department.findOne({ _id: id, site });
  if (!doc) throw new ApiError(httpStatus.BAD_REQUEST, 'Departemen tidak ditemukan');
  if (!doc.isActive) throw new ApiError(httpStatus.BAD_REQUEST, `Departemen ${doc.name} sudah tidak aktif`);
  return doc;
};

const createDepartment = async (data, site, userId) => {
  await assertUniqueName(site, data.name);
  const doc = await Department.create({ ...data, site, createdBy: userId, updatedBy: userId });
  logger.info('Departemen dibuat', { id: doc.id, by: userId });
  return doc;
};

const getDepartments = async (site, query = {}) => {
  await ensureDefaults(site);
  const filter = { site };
  if (query.search) filter.name = { $regex: escapeRegex(query.search), $options: 'i' };
  if (query.isActive !== undefined) filter.isActive = query.isActive;
  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'name';
  const sortBy = `${sortField}:${query.sortOrder === 'desc' ? 'desc' : 'asc'}`;
  return Department.paginate(filter, { sortBy, page: query.page, limit: query.limit });
};

const updateDepartment = async (id, data, site, userId) => {
  const doc = await getDepartmentById(id, site);
  if (data.name) await assertUniqueName(site, data.name, doc._id);
  Object.assign(doc, data, { updatedBy: userId });
  return doc.save();
};

/** Delete a department that no purchase request uses; a used one can only be deactivated. */
const deleteDepartment = async (id, site, userId) => {
  const doc = await getDepartmentById(id, site);
  // eslint-disable-next-line global-require
  const { PurchaseRequest } = require('../purchaseRequest/purchaseRequest.model');
  if (await PurchaseRequest.exists({ site, department: doc._id, deleted: false })) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Departemen sudah dipakai di permintaan pembelian. Nonaktifkan saja agar tidak bisa dipilih lagi.'
    );
  }
  await doc.delete(userId);
  logger.info('Departemen dihapus', { id: doc.id, by: userId });
  return doc;
};

module.exports = {
  DEFAULT_DEPARTMENTS,
  ensureDefaults,
  getDepartmentById,
  assertUsable,
  createDepartment,
  getDepartments,
  updateDepartment,
  deleteDepartment,
};
