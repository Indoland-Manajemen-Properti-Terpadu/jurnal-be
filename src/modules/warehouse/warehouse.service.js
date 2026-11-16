const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { Warehouse } = require('./warehouse.model');
const { DEFAULT_WAREHOUSE } = require('./warehouse.constant');
const { StockBalance } = require('../stock/stockBalance.model');
const { StockMovement } = require('../stock/stockMovement.model');

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getWarehouseById = async (warehouseId, site, { session } = {}) => {
  const doc = await Warehouse.findOne({ _id: warehouseId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Gudang tidak ditemukan');
  return doc;
};

const assertCodeFree = async (site, code, exceptId, session) => {
  const filter = { site, code: String(code).trim().toUpperCase() };
  if (exceptId) filter._id = { $ne: exceptId };
  if (await Warehouse.findOne(filter).session(session || null)) {
    throw new ApiError(httpStatus.CONFLICT, 'Kode gudang sudah dipakai');
  }
};

/**
 * Make `warehouse` the only default one of its site.
 */
const makeDefault = async (warehouse, session) => {
  await Warehouse.updateMany(
    { site: warehouse.site, _id: { $ne: warehouse._id }, isDefault: true },
    { $set: { isDefault: false } },
    { session }
  );
  // eslint-disable-next-line no-param-reassign
  warehouse.isDefault = true;
};

/**
 * Create a warehouse. The first warehouse of a site becomes its default one.
 * @param {Object} data - validated body
 * @param {string} site
 * @param {string} userId
 * @returns {Promise<Warehouse>}
 */
const createWarehouse = async (data, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    await assertCodeFree(site, data.code, null, session);
    const hasAny = await Warehouse.findOne({ site }).session(session);
    const [doc] = await Warehouse.create(
      [{ site, code: data.code, name: data.name, address: data.address || '', createdBy: userId, updatedBy: userId }],
      { session }
    );
    if (data.isDefault || !hasAny) {
      await makeDefault(doc, session);
      await doc.save({ session });
    }
    await session.commitTransaction();
    logger.info('Gudang dibuat', { id: doc.id, code: doc.code, by: userId });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * List warehouses of a site.
 */
const getWarehouses = async (site, query = {}) => {
  const filter = { site };
  if (query.isActive !== undefined) filter.isActive = String(query.isActive) === 'true';
  if (query.search) {
    const regex = { $regex: escapeRegex(String(query.search)), $options: 'i' };
    filter.$or = [{ code: regex }, { name: regex }];
  }
  return Warehouse.paginate(filter, { sortBy: 'code:asc', page: query.page, limit: query.limit });
};

/** Quantity or value is still on hand in the warehouse. */
const hasStock = async (warehouse, session) =>
  !!(await StockBalance.findOne({
    site: warehouse.site,
    warehouse: warehouse._id,
    $or: [{ quantity: { $gt: 0 } }, { value: { $gt: 0 } }],
  }).session(session || null));

/**
 * Update a warehouse. The default warehouse cannot be switched off (make another one the default first), and a
 * warehouse cannot be deactivated while it still holds stock.
 */
const updateWarehouse = async (warehouseId, data, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getWarehouseById(warehouseId, site, { session });
    if (data.code && data.code.toUpperCase() !== doc.code) await assertCodeFree(site, data.code, doc._id, session);
    if (data.isActive === false && doc.isActive) {
      if (doc.isDefault && data.isDefault !== false) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          'Gudang default tidak bisa dinonaktifkan. Jadikan gudang lain sebagai default dulu'
        );
      }
      if (await hasStock(doc, session)) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Gudang masih berisi stok, pindahkan atau sesuaikan stoknya dulu');
      }
    }
    if (data.isDefault === false && doc.isDefault) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Pilih gudang lain sebagai default untuk mengganti gudang default');
    }
    ['code', 'name', 'address', 'isActive'].forEach((field) => {
      if (data[field] !== undefined) doc[field] = data[field];
    });
    if (data.isDefault === true && !doc.isDefault) {
      if (doc.isActive === false) throw new ApiError(httpStatus.BAD_REQUEST, 'Gudang nonaktif tidak bisa menjadi default');
      await makeDefault(doc, session);
    }
    doc.updatedBy = userId;
    await doc.save({ session });
    await session.commitTransaction();
    logger.info('Gudang diubah', { id: doc.id, by: userId });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Delete a warehouse (soft delete). Not possible for the default warehouse or one that has ever moved stock;
 * deactivate those instead.
 */
const deleteWarehouse = async (warehouseId, site, userId) => {
  const doc = await getWarehouseById(warehouseId, site);
  if (doc.isDefault) throw new ApiError(httpStatus.BAD_REQUEST, 'Gudang default tidak bisa dihapus');
  const used = await StockMovement.findOne({ site, warehouse: doc._id }).select('_id');
  if (used) throw new ApiError(httpStatus.BAD_REQUEST, 'Gudang sudah punya riwayat stok, nonaktifkan saja');
  await doc.delete();
  logger.info('Gudang dihapus', { id: doc.id, by: userId });
  return doc;
};

/**
 * The default warehouse of a site; created when the site has no warehouse at all. Safe to call again and from
 * concurrent requests (a duplicate key means another request just created it).
 * @param {string} site
 * @param {ClientSession} [session]
 * @returns {Promise<Warehouse>}
 */
const ensureDefaultWarehouse = async (site, session) => {
  const existing = await Warehouse.findOne({ site, isDefault: true }).session(session || null);
  if (existing) return existing;
  const any = await Warehouse.findOne({ site, isActive: true })
    .sort({ createdAt: 1 })
    .session(session || null);
  if (any) {
    // warehouses exist but none is the default (not created through this module): the oldest active one becomes it
    any.isDefault = true;
    await any.save({ session });
    return any;
  }
  try {
    const [created] = await Warehouse.create([{ site, ...DEFAULT_WAREHOUSE, isDefault: true }], { session });
    logger.info('Gudang default dibuat', { site: String(site), id: created.id });
    return created;
  } catch (error) {
    if (error && error.code === 11000 && !session) {
      return Warehouse.findOne({ site, isDefault: true });
    }
    throw error;
  }
};

/**
 * The warehouse a stock document works on. When the document names one it must be an active warehouse of the site.
 * When it names none: a site with a single active warehouse uses it (a site without any gets the default one); a
 * site with several makes the user choose.
 * @param {string} site
 * @param {string} [warehouseId]
 * @param {ClientSession} [session]
 * @returns {Promise<Warehouse>}
 * @throws {ApiError} 400 when a warehouse is needed but not given or not usable
 */
const resolveWarehouse = async (site, warehouseId, session) => {
  if (warehouseId) {
    const doc = await Warehouse.findOne({ _id: warehouseId, site }).session(session || null);
    if (!doc) throw new ApiError(httpStatus.BAD_REQUEST, 'Gudang tidak ditemukan');
    if (!doc.isActive) throw new ApiError(httpStatus.BAD_REQUEST, `Gudang ${doc.name} tidak aktif`);
    return doc;
  }
  const active = await Warehouse.find({ site, isActive: true })
    .limit(2)
    .session(session || null);
  if (active.length === 0) return ensureDefaultWarehouse(site, session);
  if (active.length === 1) return active[0];
  throw new ApiError(httpStatus.BAD_REQUEST, 'Gudang wajib dipilih karena ada lebih dari satu gudang aktif');
};

module.exports = {
  getWarehouseById,
  createWarehouse,
  getWarehouses,
  updateWarehouse,
  deleteWarehouse,
  ensureDefaultWarehouse,
  resolveWarehouse,
};
