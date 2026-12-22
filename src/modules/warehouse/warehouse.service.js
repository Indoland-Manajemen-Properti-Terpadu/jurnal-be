const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { Warehouse } = require('./warehouse.model');
const { DEFAULT_WAREHOUSE } = require('./warehouse.constant');
const { StockBalance } = require('../stock/stockBalance.model');
const { StockMovement } = require('../stock/stockMovement.model');
const { WarehouseMinStock } = require('./warehouseMinStock.model');
const { WarehouseAuditLog } = require('./warehouseAuditLog.model');
const { Product } = require('../product/product.model');
const { StockOpname } = require('../stock/stockOpname.model');
const { OPNAME_STATUS, TRANSFER_STATUS } = require('../stock/stock.constant');
const { StockTransfer } = require('../stock/stockTransfer.model');
const { frozenBy } = require('../stock/stock.freeze');
const { User } = require('../../models/user.model');
const settingService = require('../setting/setting.service');
const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { PO_RECEIVABLE_STATUSES } = require('../purchaseOrder/purchaseOrder.constant');
const { roundMoney } = require('../../utils/money');
const {
  nextCode,
  stockStatus,
  combinedAverageCosts,
  deactivationReasons,
  changedFields,
  stockValue,
} = require('./warehouse.rules');

const pick = (object, keys) =>
  Object.fromEntries(keys.filter((key) => object[key] !== undefined).map((key) => [key, object[key]]));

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

const assertNameFree = async (site, name, exceptId, session) => {
  const filter = { site, name: { $regex: `^${escapeRegex(String(name).trim())}$`, $options: 'i' } };
  if (exceptId) filter._id = { $ne: exceptId };
  if (await Warehouse.findOne(filter).session(session || null)) {
    throw new ApiError(httpStatus.CONFLICT, 'Nama gudang sudah dipakai');
  }
};

const assertPic = async (site, picUserId, session = null) => {
  if (!picUserId) return;
  if (!(await User.exists({ _id: picUserId, site }).session(session))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Penanggung jawab tidak ditemukan');
  }
};

const log = (warehouse, action, changes, userId, session) =>
  WarehouseAuditLog.create([{ site: warehouse.site, warehouse: warehouse._id, action, changes, performedBy: userId }], {
    session,
  });

/** id -> `{ id, name }` of the users given (the name of the person in charge, of who changed something). */
const loadUsers = async (ids) => {
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  if (unique.length === 0) return new Map();
  const users = await User.find({ _id: { $in: unique } })
    .setOptions({ autopopulate: false })
    .select('name email')
    .lean();
  return new Map(users.map((u) => [String(u._id), { id: String(u._id), name: u.name || u.email }]));
};

const FIELDS = ['code', 'name', 'address', 'city', 'postalCode', 'phone', 'notes', 'picUserId'];

/** Run `work(session)` in a transaction. */
const inTransaction = async (work, externalSession = null) => {
  if (externalSession) return work(externalSession);
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const result = await work(session);
    await session.commitTransaction();
    return result;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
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
 * Whether a warehouse was ever named by a document: stock movements, transfers (also the rejected or cancelled ones,
 * which moved nothing), stock opnames (also drafts), purchase requests, orders and goods receipts. A used warehouse
 * cannot be deleted and keeps its code, or those documents would point at a warehouse that does not exist.
 */
const isUsed = async (warehouse, session) => {
  const { site, _id: id } = warehouse;
  const { PurchaseRequest, GoodsReceipt } = mongoose.models;
  const asked = [
    StockMovement.exists({ site, warehouse: id }),
    StockTransfer.exists({ site, $or: [{ fromWarehouse: id }, { toWarehouse: id }] }),
    StockOpname.exists({ site, warehouse: id }),
    PurchaseOrder.exists({ site, warehouse: id }),
    GoodsReceipt && GoodsReceipt.exists({ site, warehouse: id }),
    PurchaseRequest && PurchaseRequest.exists({ site, deliveryWarehouse: id }),
  ]
    .filter(Boolean)
    .map((query) => query.session(session || null));
  return (await Promise.all(asked)).some(Boolean);
};

/** Ids of the warehouses of the site that some document names (see `isUsed`), for the list. */
const usedWarehouseIds = async (site) => {
  const { PurchaseRequest, GoodsReceipt } = mongoose.models;
  const lists = await Promise.all([
    StockMovement.distinct('warehouse', { site }),
    StockTransfer.distinct('fromWarehouse', { site }),
    StockTransfer.distinct('toWarehouse', { site }),
    StockOpname.distinct('warehouse', { site }),
    PurchaseOrder.distinct('warehouse', { site }),
    GoodsReceipt ? GoodsReceipt.distinct('warehouse', { site }) : [],
    PurchaseRequest ? PurchaseRequest.distinct('deliveryWarehouse', { site }) : [],
  ]);
  return lists.flat().filter(Boolean);
};

/** Every code ever given to a warehouse of the site, deleted ones too, so a deleted code is not handed out again. */
const allCodesOf = async (site, session) =>
  (
    await Warehouse.collection
      .find({ site: new mongoose.Types.ObjectId(String(site)) }, { projection: { code: 1 }, session: session || undefined })
      .toArray()
  ).map((w) => w.code);

/**
 * Create a warehouse. The code is generated (`GDG-###`) when not given. The first warehouse of a site becomes its default one.
 * @param {Object} data - validated body
 * @param {string} site
 * @param {string} userId
 * @returns {Promise<Warehouse>}
 */
const createWarehouse = async (data, site, userId, externalSession = null) => {
  await assertPic(site, data.picUserId, externalSession);
  const doc = await inTransaction(async (session) => {
    const code = data.code || nextCode(await allCodesOf(site, session));
    await assertCodeFree(site, code, null, session);
    await assertNameFree(site, data.name, null, session);
    const hasAny = await Warehouse.findOne({ site }).session(session);
    const [created] = await Warehouse.create(
      [{ site, code, ...pick(data, FIELDS.slice(1)), createdBy: userId, updatedBy: userId }],
      { session }
    );
    if (data.isDefault || !hasAny) {
      await makeDefault(created, session);
      await created.save({ session });
    }
    await log(created, 'CREATE', changedFields({}, created, FIELDS), userId, session);
    return created;
  }, externalSession);
  if (!externalSession) logger.info('Gudang dibuat', { id: doc.id, code: doc.code, by: userId });
  return doc;
};

/** Stock figures per warehouse of a site, from the balances: products with stock and their value at the combined average cost. */
const loadStockFigures = async (site) => {
  const balances = await StockBalance.find({ site }).select('product warehouse quantity value').lean();
  const average = combinedAverageCosts(balances);
  const byWarehouse = new Map();
  const allProducts = new Set();
  balances
    .filter((b) => b.quantity > 0)
    .forEach((b) => {
      const key = String(b.warehouse);
      const entry = byWarehouse.get(key) || { products: new Set(), value: 0 };
      entry.products.add(String(b.product));
      entry.value += b.quantity * (average.get(String(b.product)) || 0);
      byWarehouse.set(key, entry);
      allProducts.add(String(b.product));
    });
  return { byWarehouse, allProducts, average };
};

/**
 * List warehouses with their item count, inventory value and whether they can be deleted, and a summary of the
 * whole site (not only of the page): active warehouses, products in stock, inventory value.
 */
const getWarehouses = async (site, query = {}) => {
  const filter = { site };
  let { status } = query;
  if (!status) {
    if (query.isActive === undefined) status = 'all';
    else status = String(query.isActive) === 'true' ? 'active' : 'inactive';
  }
  if (status !== 'all') filter.isActive = status === 'active';
  const search = query.q || query.search;
  if (search) {
    const regex = { $regex: escapeRegex(String(search)), $options: 'i' };
    filter.$or = [{ code: regex }, { name: regex }, { city: regex }];
  }
  const [result, figures, precision, totals, usedIds] = await Promise.all([
    Warehouse.paginate(filter, {
      sortBy: 'isDefault:desc,code:asc',
      page: query.page,
      limit: query.limit,
    }),
    loadStockFigures(site),
    settingService.getDecimalPrecision(site),
    Promise.all([Warehouse.countDocuments({ site }), Warehouse.countDocuments({ site, isActive: true })]),
    usedWarehouseIds(site),
  ]);
  const used = new Set(usedIds.map(String));
  const users = await loadUsers(result.results.map((doc) => doc.picUserId));
  const counting = await StockOpname.find({ site, status: { $in: ['counting', 'pending_approval'] } })
    .select('warehouse number')
    .lean();
  const runningOf = new Map(counting.map((o) => [String(o.warehouse), { id: String(o._id), number: o.number }]));
  const results = result.results.map((doc) => {
    const entry = figures.byWarehouse.get(String(doc._id));
    return {
      ...doc.toJSON(),
      status: doc.isActive ? 'active' : 'inactive',
      picUser: users.get(String(doc.picUserId)) || null,
      runningOpname: runningOf.get(String(doc._id)) || null,
      itemCount: entry ? entry.products.size : 0,
      inventoryValue: roundMoney(entry ? entry.value : 0, precision),
      canDelete: !doc.isDefault && !used.has(String(doc._id)),
    };
  });
  const totalValue = [...figures.byWarehouse.values()].reduce((sum, e) => sum + e.value, 0);
  return {
    ...result,
    results,
    precision,
    summary: {
      totalCount: totals[0],
      activeCount: totals[1],
      itemCount: figures.allProducts.size,
      inventoryValue: roundMoney(totalValue, precision),
    },
  };
};

/** Dropdown list: active warehouses only, the default one first. */
const getWarehouseOptions = async (site) => {
  const docs = await Warehouse.find({ site, isActive: true })
    .sort({ isDefault: -1, code: 1 })
    .select('code name isDefault')
    .lean();
  return docs.map((w) => ({ id: String(w._id), code: w.code, name: w.name, isDefault: !!w.isDefault }));
};

/**
 * Stock of a warehouse per product: quantity, unit, average cost (combined over all warehouses), value, minimum and
 * status. Only products that are tracked and have stock here, or a minimum set here, appear.
 */
const getWarehouseStock = async (warehouseId, site) => {
  const warehouse = await getWarehouseById(warehouseId, site);
  const [balances, mins, precision] = await Promise.all([
    StockBalance.find({ site }).select('product warehouse quantity value').lean(),
    WarehouseMinStock.find({ site, warehouse: warehouse._id }).lean(),
    settingService.getDecimalPrecision(site),
  ]);
  const average = combinedAverageCosts(balances);
  const here = new Map(
    balances.filter((b) => String(b.warehouse) === String(warehouse._id)).map((b) => [String(b.product), b])
  );
  const minByProduct = new Map(mins.map((m) => [String(m.product), m.minQty]));
  const productIds = [...new Set([...here.keys(), ...minByProduct.keys()])];
  const products = await Product.find({ _id: { $in: productIds }, site, deleted: false })
    .setOptions({ autopopulate: false })
    .populate({ path: 'unit', select: 'name', options: { autopopulate: false } })
    .select('name sku unit')
    .lean();

  const rows = products
    .map((product) => {
      const id = String(product._id);
      const quantity = here.has(id) ? here.get(id).quantity : 0;
      const minQty = minByProduct.get(id) || 0;
      const avgCost = average.get(id) || 0;
      return {
        productId: id,
        name: product.name,
        sku: product.sku,
        unit: product.unit ? product.unit.name : null,
        quantity,
        minQty,
        status: stockStatus(quantity, minQty),
        belowMin: minQty > 0 && quantity < minQty,
        avgCost: roundMoney(avgCost, precision),
        value: roundMoney(stockValue(quantity, avgCost), precision),
        // the raw value is summed below: the total is not the sum of the rounded rows
        raw: quantity * avgCost,
      };
    })
    .filter((row) => row.quantity > 0 || row.minQty > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
  const totalValue = roundMoney(
    rows.reduce((sum, row) => sum + row.raw, 0),
    precision
  );
  return {
    warehouseId: String(warehouse._id),
    precision,
    items: rows.map(({ raw, ...row }) => row),
    summary: {
      itemCount: rows.filter((row) => row.quantity > 0).length,
      inventoryValue: totalValue,
      belowMinCount: rows.filter((row) => row.belowMin).length,
    },
  };
};

/** One warehouse with its person in charge, who created it, and the stock summary. */
const getWarehouseDetail = async (warehouseId, site) => {
  const doc = await getWarehouseById(warehouseId, site);
  const [stock, used, users, runningOpname, lastOpname] = await Promise.all([
    getWarehouseStock(warehouseId, site),
    isUsed(doc),
    loadUsers([doc.picUserId, doc.createdBy]),
    frozenBy(site, doc._id),
    StockOpname.findOne({ site, warehouse: doc._id, status: OPNAME_STATUS.POSTED })
      .sort({ date: -1 })
      .select('number date')
      .lean(),
  ]);
  return {
    ...doc.toJSON(),
    runningOpname,
    lastOpname: lastOpname ? { id: String(lastOpname._id), number: lastOpname.number, date: lastOpname.date } : null,
    picUser: users.get(String(doc.picUserId)) || null,
    createdByUser: users.get(String(doc.createdBy)) || null,
    status: doc.isActive ? 'active' : 'inactive',
    canDelete: !doc.isDefault && !used,
    codeLocked: used,
    precision: stock.precision,
    summary: stock.summary,
  };
};

/**
 * Update the data of a warehouse (not its default or active state, those have their own calls). The code is locked
 * once the warehouse has been used in a document.
 */
const updateWarehouse = async (warehouseId, data, site, userId) => {
  await assertPic(site, data.picUserId);
  const doc = await inTransaction(async (session) => {
    const current = await getWarehouseById(warehouseId, site, { session });
    const before = current.toObject();
    if (data.code && data.code.toUpperCase() !== current.code) {
      if (await isUsed(current, session)) {
        throw new ApiError(httpStatus.CONFLICT, 'Kode terkunci karena gudang sudah dipakai di transaksi');
      }
      await assertCodeFree(site, data.code, current._id, session);
    }
    if (data.name && data.name.toLowerCase() !== current.name.toLowerCase()) {
      await assertNameFree(site, data.name, current._id, session);
    }
    FIELDS.forEach((field) => {
      if (data[field] !== undefined) current[field] = data[field] === '' && field === 'picUserId' ? null : data[field];
    });
    current.updatedBy = userId;
    await current.save({ session });
    const changes = changedFields(before, current.toObject(), FIELDS);
    if (changes.length > 0) await log(current, 'UPDATE', changes, userId, session);
    return current;
  });
  logger.info('Gudang diubah', { id: doc.id, by: userId });
  return doc;
};

/** Make an active warehouse the default one of its site. */
const setDefaultWarehouse = async (warehouseId, site, userId) => {
  const doc = await inTransaction(async (session) => {
    const current = await getWarehouseById(warehouseId, site, { session });
    if (!current.isActive) throw new ApiError(httpStatus.BAD_REQUEST, 'Gudang nonaktif tidak bisa menjadi gudang utama');
    if (current.isDefault) return current;
    const previous = await Warehouse.findOne({ site, isDefault: true }).session(session);
    await makeDefault(current, session);
    current.updatedBy = userId;
    await current.save({ session });
    await log(current, 'SET_DEFAULT', [{ field: 'isDefault', from: false, to: true }], userId, session);
    if (previous) {
      await log(previous, 'UPDATE', [{ field: 'isDefault', from: true, to: false }], userId, session);
    }
    return current;
  });
  logger.info('Gudang utama diganti', { id: doc.id, by: userId });
  return doc;
};

/** Reasons the warehouse cannot be switched off now. */
const getDeactivationReasons = async (warehouse, session) => {
  const [stockedRows, precision] = await Promise.all([
    StockBalance.find({
      site: warehouse.site,
      warehouse: warehouse._id,
      $or: [{ quantity: { $ne: 0 } }, { value: { $ne: 0 } }],
    })
      .select('value')
      .session(session || null)
      .lean(),
    settingService.getDecimalPrecision(warehouse.site),
  ]);
  const stocked = stockedRows.length;
  // summed raw, rounded once; the screens drop it for a role without Nilai Persediaan
  const stockedValue = roundMoney(
    stockedRows.reduce((sum, row) => sum + row.value, 0),
    precision
  );
  // purchase orders that wait for goods and name this warehouse; a transfer that waits for approval is counted below
  const openPurchaseOrders = await PurchaseOrder.countDocuments({
    site: warehouse.site,
    warehouse: warehouse._id,
    status: { $in: PO_RECEIVABLE_STATUSES },
  }).session(session || null);
  const runningOpname = await frozenBy(warehouse.site, warehouse._id, session);
  // transfers that wait for approval name this warehouse as source or target
  const waiting = await StockTransfer.find({
    site: warehouse.site,
    status: TRANSFER_STATUS.PENDING_APPROVAL,
    $or: [{ fromWarehouse: warehouse._id }, { toWarehouse: warehouse._id }],
  })
    .select('transactionNumber')
    .sort({ transactionDate: 1, createdAt: 1 })
    .limit(20)
    .session(session || null)
    .lean();
  const openTransfers = waiting.map((t) => ({ id: String(t._id), number: t.transactionNumber }));
  return deactivationReasons({
    isDefault: warehouse.isDefault,
    stockedProducts: stocked,
    stockedValue,
    openPurchaseOrders,
    openTransfers,
    runningOpname,
  });
};

/**
 * Switch a warehouse on or off. Switching off is refused (409) with every reason at once.
 * @param {'active'|'inactive'} status
 */
const setWarehouseStatus = async (warehouseId, status, site, userId) => {
  const doc = await inTransaction(async (session) => {
    const current = await getWarehouseById(warehouseId, site, { session });
    const active = status === 'active';
    if (current.isActive === active) return current;
    if (!active) {
      const reasons = await getDeactivationReasons(current, session);
      if (reasons.length > 0) {
        throw new ApiError(httpStatus.CONFLICT, 'Gudang belum bisa dinonaktifkan', { reasons });
      }
    }
    current.isActive = active;
    current.updatedBy = userId;
    await current.save({ session });
    await log(
      current,
      active ? 'ACTIVATE' : 'DEACTIVATE',
      [{ field: 'status', from: active ? 'inactive' : 'active', to: status }],
      userId,
      session
    );
    return current;
  });
  logger.info('Status gudang diubah', { id: doc.id, active: doc.isActive, by: userId });
  return doc;
};

/**
 * Save the minimum stock per product of a warehouse. A product listed with 0 is no longer watched. Products
 * that are not tracked (or do not exist) are refused.
 * @param {Array<{productId: string, minQty: number}>} items
 */
const setMinStock = async (warehouseId, items, site, userId) => {
  const ids = items.map((item) => String(item.productId));
  if (new Set(ids).size !== ids.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Produk tidak boleh dobel');
  const products = await Product.find({ _id: { $in: ids }, site, deleted: false, 'inventoryInfo.isTracked': true })
    .setOptions({ autopopulate: false })
    .select('_id')
    .lean();
  if (products.length !== ids.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Satu atau lebih produk tidak ditemukan atau tidak dilacak stoknya');
  }
  await inTransaction(async (session) => {
    const warehouse = await getWarehouseById(warehouseId, site, { session });
    const existing = await WarehouseMinStock.find({ site, warehouse: warehouse._id, product: { $in: ids } }).session(
      session
    );
    const before = new Map(existing.map((row) => [String(row.product), row.minQty]));
    const changes = items
      .filter((item) => (before.get(String(item.productId)) || 0) !== item.minQty)
      .map((item) => ({
        field: `minQty:${item.productId}`,
        from: before.get(String(item.productId)) || 0,
        to: item.minQty,
      }));
    await Promise.all(
      items.map((item) =>
        item.minQty > 0
          ? WarehouseMinStock.updateOne(
              { site, warehouse: warehouse._id, product: item.productId },
              { $set: { minQty: item.minQty } },
              { upsert: true, session }
            )
          : WarehouseMinStock.deleteOne({ site, warehouse: warehouse._id, product: item.productId }, { session })
      )
    );
    if (changes.length > 0) await log(warehouse, 'MIN_STOCK', changes, userId, session);
  });
  return getWarehouseStock(warehouseId, site);
};

/** Users of the site that can be the person in charge of a warehouse (the dropdown of the form). */
const getPicOptions = async (site) => {
  const users = await User.find({ site, isActive: { $ne: false } })
    .setOptions({ autopopulate: false })
    .select('name email')
    .sort({ name: 1 })
    .lean();
  return users.map((u) => ({ id: String(u._id), name: u.name || u.email, email: u.email }));
};

/** Change history of a warehouse, newest first. */
const getAuditLog = async (warehouseId, site, query = {}) => {
  await getWarehouseById(warehouseId, site);
  const result = await WarehouseAuditLog.paginate(
    { site, warehouse: warehouseId },
    { sortBy: 'createdAt:desc', page: query.page, limit: query.limit }
  );
  const users = await loadUsers(result.results.map((row) => row.performedBy));
  return {
    ...result,
    results: result.results.map((row) => ({ ...row.toJSON(), performedByUser: users.get(String(row.performedBy)) || null })),
  };
};

/**
 * Delete a warehouse (soft delete). Only a warehouse that was never used in a document, and is not the default one;
 * deactivate the others instead (409).
 */
const deleteWarehouse = async (warehouseId, site, userId) => {
  const doc = await inTransaction(async (session) => {
    const current = await getWarehouseById(warehouseId, site, { session });
    if (current.isDefault) throw new ApiError(httpStatus.CONFLICT, 'Gudang utama tidak bisa dihapus');
    if (await isUsed(current, session)) {
      throw new ApiError(httpStatus.CONFLICT, 'Gudang sudah pernah dipakai di dokumen, nonaktifkan saja');
    }
    await current.delete();
    await log(current, 'DELETE', [], userId, session);
    return current;
  });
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
 * When it names none, the default warehouse is used (a site without any warehouse gets one created).
 * @param {string} site
 * @param {string} [warehouseId]
 * @param {ClientSession} [session]
 * @returns {Promise<Warehouse>}
 * @throws {ApiError} 400 when the named warehouse does not exist or is not active
 */
const resolveWarehouse = async (site, warehouseId, session) => {
  if (warehouseId) {
    const doc = await Warehouse.findOne({ _id: warehouseId, site }).session(session || null);
    if (!doc) throw new ApiError(httpStatus.BAD_REQUEST, 'Gudang tidak ditemukan');
    if (!doc.isActive) throw new ApiError(httpStatus.BAD_REQUEST, `Gudang ${doc.name} tidak aktif`);
    return doc;
  }
  return ensureDefaultWarehouse(site, session);
};

module.exports = {
  getUsedWarehouseCodes: allCodesOf,
  getWarehouseById,
  createWarehouse,
  getWarehouses,
  getWarehouseOptions,
  getPicOptions,
  getWarehouseDetail,
  getWarehouseStock,
  updateWarehouse,
  setDefaultWarehouse,
  setWarehouseStatus,
  setMinStock,
  getAuditLog,
  deleteWarehouse,
  ensureDefaultWarehouse,
  resolveWarehouse,
};
