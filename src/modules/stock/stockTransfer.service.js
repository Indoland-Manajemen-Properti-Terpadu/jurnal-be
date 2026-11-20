const httpStatus = require('http-status');
const moment = require('moment-timezone');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');
const { StockTransfer } = require('./stockTransfer.model');
const stockService = require('./stock.service');
const { MOVEMENT_TYPE, STOCK_SOURCE, TRANSFER_STATUS, QTY_PRECISION } = require('./stock.constant');
const { Warehouse } = require('../warehouse/warehouse.model');
const { Product } = require('../product/product.model');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const common = require('../purchase/purchase.common');
const settingService = require('../setting/setting.service');
const { roundMoney } = require('../../utils/money');

const APP_TIMEZONE = 'Asia/Jakarta';
const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getTransferById = async (transferId, site, { session } = {}) => {
  const doc = await StockTransfer.findOne({ _id: transferId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Pindah barang tidak ditemukan');
  return doc;
};

/** Both warehouses must exist, be active and differ. */
const assertWarehouses = async (site, fromId, toId, session) => {
  if (String(fromId) === String(toId)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Gudang asal dan tujuan harus berbeda');
  }
  const found = await Warehouse.find({ site, _id: { $in: [fromId, toId] } }).session(session);
  if (found.length !== 2) throw new ApiError(httpStatus.BAD_REQUEST, 'Gudang tidak ditemukan');
  const inactive = found.find((w) => !w.isActive);
  if (inactive) throw new ApiError(httpStatus.BAD_REQUEST, `Gudang ${inactive.name} tidak aktif`);
};

/**
 * Move stock from one warehouse to another. Each line takes its quantity out of the source at the average cost of that
 * moment and brings the same value into the target, in one transaction. No journal: the inventory account belongs to
 * the product, not the warehouse, so the value on the books does not change. A closed period still stops it.
 * @param {Object} data - transactionDate, fromWarehouse, toWarehouse, items [{ product, quantity }], memo
 * @param {string} site
 * @param {string} userId
 * @returns {Promise<StockTransfer>}
 */
const createTransfer = async (data, site, userId) => {
  const today = moment.tz(APP_TIMEZONE).format('YYYY-MM-DD');
  if (moment.tz(data.transactionDate, APP_TIMEZONE).format('YYYY-MM-DD') > today) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tanggal pindah barang tidak boleh di masa depan');
  }
  const ids = data.items.map((item) => String(item.product));
  if (new Set(ids).size !== ids.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Produk tidak boleh dobel');
  const tracked = await Product.countDocuments({ _id: { $in: ids }, site, deleted: false, 'inventoryInfo.isTracked': true });
  if (tracked !== ids.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Satu atau lebih produk tidak ditemukan atau tidak dilacak stoknya');
  }
  await common.assertPeriodOpen(data.transactionDate, site);

  const transfer = await stockService.runInTransaction(async (session) => {
    await assertWarehouses(site, data.fromWarehouse, data.toWarehouse, session);
    const transactionNumber = await generatePurchaseNumber(site, 'stockTransfer', { session });
    const [doc] = await StockTransfer.create(
      [
        {
          site,
          transactionNumber,
          transactionDate: data.transactionDate,
          fromWarehouse: data.fromWarehouse,
          toWarehouse: data.toWarehouse,
          items: data.items.map((item) => ({ product: item.product, quantity: item.quantity })),
          memo: data.memo || '',
          createdBy: userId,
        },
      ],
      { session }
    );

    // one line after the other: each one reads the balance the one before wrote
    await doc.items.reduce(
      (previous, line) =>
        previous.then(async () => {
          const source = { type: STOCK_SOURCE.TRANSFER, id: doc._id, itemId: line._id };
          const out = await stockService.issue({
            site,
            product: line.product,
            warehouse: data.fromWarehouse,
            quantity: line.quantity,
            date: data.transactionDate,
            type: MOVEMENT_TYPE.TRANSFER_OUT,
            source,
            userId,
            session,
          });
          const value = Math.abs(out.value);
          await stockService.receive({
            site,
            product: line.product,
            warehouse: data.toWarehouse,
            quantity: line.quantity,
            value,
            date: data.transactionDate,
            type: MOVEMENT_TYPE.TRANSFER_IN,
            source,
            userId,
            session,
          });
          Object.assign(line, { unitCost: out.unitCost, value });
        }),
      Promise.resolve()
    );
    await doc.save({ session });
    return doc;
  });
  logger.info('Pindah barang dicatat', { id: transfer.id, number: transfer.transactionNumber, by: userId });
  return transfer;
};

/**
 * Void a transfer: both sides are undone with reversal movements. Refused when the stock that arrived in the target
 * has been used meanwhile (the balance there would go negative).
 */
const voidTransfer = async (transferId, reason, site, userId) => {
  const transfer = await stockService.runInTransaction(async (session) => {
    const doc = await getTransferById(transferId, site, { session });
    common.assertStatus(doc, [TRANSFER_STATUS.POSTED], 'Pindah barang sudah dibatalkan');
    await common.assertPeriodOpen(doc.transactionDate, site);
    await stockService.reverse({
      site,
      source: { type: STOCK_SOURCE.TRANSFER, id: doc._id },
      // dated today: a reversal cannot be dated before the movement that came after the transfer
      userId,
      session,
    });
    Object.assign(doc, { status: TRANSFER_STATUS.VOID, voidReason: reason, voidedAt: new Date(), voidedBy: userId });
    await doc.save({ session });
    return doc;
  });
  logger.info('Pindah barang dibatalkan', { id: transfer.id, by: userId });
  return transfer;
};

/** One transfer with names of the warehouses and products, for the detail screen. */
const describeTransfers = async (site, docs) => {
  const [warehouses, products, precision] = await Promise.all([
    Warehouse.find({ site, _id: { $in: docs.flatMap((d) => [d.fromWarehouse, d.toWarehouse]) } })
      .select('code name')
      .lean(),
    Product.find({ site, _id: { $in: docs.flatMap((d) => d.items.map((i) => i.product)) } })
      .setOptions({ autopopulate: false })
      .populate({ path: 'unit', select: 'name', options: { autopopulate: false } })
      .select('name sku unit')
      .lean(),
    settingService.getDecimalPrecision(site),
  ]);
  const warehouseOf = new Map(warehouses.map((w) => [String(w._id), { id: String(w._id), code: w.code, name: w.name }]));
  const productOf = new Map(products.map((p) => [String(p._id), p]));
  return docs.map((doc) => ({
    ...doc.toJSON(),
    precision,
    from: warehouseOf.get(String(doc.fromWarehouse)) || null,
    to: warehouseOf.get(String(doc.toWarehouse)) || null,
    productCount: doc.items.length,
    items: doc.items.map((item) => {
      const product = productOf.get(String(item.product));
      return {
        id: String(item._id),
        productId: String(item.product),
        name: product ? product.name : '-',
        sku: product ? product.sku : null,
        unit: product && product.unit ? product.unit.name : null,
        quantity: round(item.quantity, QTY_PRECISION),
        unitCost: roundMoney(item.unitCost, precision),
        value: roundMoney(item.value, precision),
      };
    }),
  }));
};

const getTransferDetail = async (transferId, site) => {
  const doc = await getTransferById(transferId, site);
  const [detail] = await describeTransfers(site, [doc]);
  return detail;
};

/** Transfers of a site, newest first. Filters: status, warehouse (from or to), q (number), startDate, endDate. */
const getTransfers = async (site, query = {}) => {
  const filter = { site };
  if (query.status) filter.status = query.status;
  if (query.warehouse) filter.$or = [{ fromWarehouse: query.warehouse }, { toWarehouse: query.warehouse }];
  if (query.q) filter.transactionNumber = { $regex: escapeRegex(String(query.q)), $options: 'i' };
  if (query.startDate || query.endDate) {
    filter.transactionDate = {};
    if (query.startDate) filter.transactionDate.$gte = moment.tz(query.startDate, APP_TIMEZONE).startOf('day').toDate();
    if (query.endDate) filter.transactionDate.$lte = moment.tz(query.endDate, APP_TIMEZONE).endOf('day').toDate();
  }
  const result = await StockTransfer.paginate(filter, {
    sortBy: 'transactionDate:desc,createdAt:desc',
    page: query.page,
    limit: query.limit,
  });
  return { ...result, results: await describeTransfers(site, result.results) };
};

module.exports = { createTransfer, voidTransfer, getTransferById, getTransferDetail, getTransfers };
