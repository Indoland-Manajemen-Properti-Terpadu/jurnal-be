const httpStatus = require('http-status');
const mongoose = require('mongoose');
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
const { User } = require('../../models/user.model');
const engine = require('../approval/approval.engine');
const approvalService = require('../approval/approval.service');
const { assertNotFrozen } = require('./stock.freeze');
const { isUnrestricted } = require('../../utils/permissionRights');

const APPROVAL_STEP = 'STOCK_TRANSFER';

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
 * Take the quantity of each line out of the source warehouse at the average cost of that moment and bring the same
 * value into the target, in the caller's transaction. No journal: the inventory account belongs to the product, not the
 * warehouse, so the value on the books does not change.
 */
const moveStock = async (doc, date, userId, session) => {
  // one line after the other: each one reads the balance the one before wrote
  await doc.items.reduce(
    (previous, line) =>
      previous.then(async () => {
        const source = { type: STOCK_SOURCE.TRANSFER, id: doc._id, itemId: line._id };
        const out = await stockService.issue({
          site: doc.site,
          product: line.product,
          warehouse: doc.fromWarehouse,
          quantity: line.quantity,
          date,
          type: MOVEMENT_TYPE.TRANSFER_OUT,
          source,
          userId,
          session,
        });
        const value = Math.abs(out.value);
        await stockService.receive({
          site: doc.site,
          product: line.product,
          warehouse: doc.toWarehouse,
          quantity: line.quantity,
          value,
          date,
          type: MOVEMENT_TYPE.TRANSFER_IN,
          source,
          userId,
          session,
        });
        Object.assign(line, { unitCost: out.unitCost, value });
      }),
    Promise.resolve()
  );
};

/**
 * Request a transfer between warehouses. It waits for approval (Settings > Alur Persetujuan) and moves no stock
 * until then. Refused when a warehouse is being counted (stock opname).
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
  const plan = await approvalService.getPlanFor(site, APPROVAL_STEP);

  const transfer = await stockService.runInTransaction(async (session) => {
    await assertWarehouses(site, data.fromWarehouse, data.toWarehouse, session);
    await assertNotFrozen(site, data.fromWarehouse, session);
    await assertNotFrozen(site, data.toWarehouse, session);
    const transactionNumber = await generatePurchaseNumber(site, 'stockTransfer', { session });
    const doc = new StockTransfer({
      site,
      transactionNumber,
      transactionDate: data.transactionDate,
      fromWarehouse: data.fromWarehouse,
      toWarehouse: data.toWarehouse,
      items: data.items.map((item) => ({ product: item.product, quantity: item.quantity })),
      memo: data.memo || '',
      createdBy: userId,
    });
    engine.submitForApproval(doc, plan);
    await doc.save({ session });
    return doc;
  });
  logger.info('Pindah barang diajukan', { id: transfer.id, number: transfer.transactionNumber, by: userId });
  return transfer;
};

/**
 * Approve the waiting level. After the last level the stock moves: the quantities leave the source and enter the target
 * and the transfer is marked posted in the same transaction, so a transfer is never approved without its movements.
 * The movements are dated the day of the approval (the day the stock really moves). Refused when a warehouse is being
 * counted, when the source has too little stock, or when the period is closed.
 * @param {Object} actor - the user (with `accessRole`)
 * @param {Object} [options]
 * @param {Date} [options.date] - day of the movements, today unless a script loads past data
 */
const approveTransfer = async (transferId, note, site, actor, { date: movementDate = new Date() } = {}) => {
  // Super Admin is the designated exception to the separation-of-duties rule.
  const segregation = !isUnrestricted(actor);
  const transfer = await stockService.runInTransaction(async (session) => {
    const doc = await getTransferById(transferId, site, { session });
    common.assertStatus(doc, [TRANSFER_STATUS.PENDING_APPROVAL], 'Pindah barang tidak sedang menunggu persetujuan');
    const isLast = engine.recordApproval(doc, actor, note, { segregation });
    if (isLast) {
      const date = movementDate;
      await common.assertPeriodOpen(date, site);
      await assertWarehouses(site, doc.fromWarehouse, doc.toWarehouse, session);
      await moveStock(doc, date, actor.id, session);
      Object.assign(doc, { status: TRANSFER_STATUS.POSTED, postedAt: date });
    }
    await doc.save({ session });
    return doc;
  });
  logger.info('Pindah barang disetujui', { id: transfer.id, status: transfer.status, by: actor.id });
  return transfer;
};

/** Reject a waiting transfer with a reason. It never moved stock; a new request can be made. */
const rejectTransfer = async (transferId, reason, site, actor) => {
  const doc = await getTransferById(transferId, site);
  common.assertStatus(doc, [TRANSFER_STATUS.PENDING_APPROVAL], 'Pindah barang tidak sedang menunggu persetujuan');
  engine.recordRejection(doc, actor, reason, { segregation: !isUnrestricted(actor) });
  doc.status = TRANSFER_STATUS.REJECTED;
  await doc.save();
  logger.info('Pindah barang ditolak', { id: doc.id, by: actor.id });
  return doc;
};

/**
 * Cancel a transfer. One that still waits for approval is simply withdrawn (it moved nothing). A posted one is undone
 * with reversal movements on both sides, and refused when the stock that arrived in the target has been used
 * meanwhile (the balance there would go negative) or when a warehouse is being counted.
 */
const voidTransfer = async (transferId, reason, site, userId) => {
  const transfer = await stockService.runInTransaction(async (session) => {
    const doc = await getTransferById(transferId, site, { session });
    common.assertStatus(
      doc,
      [TRANSFER_STATUS.PENDING_APPROVAL, TRANSFER_STATUS.POSTED],
      'Hanya pindah barang yang menunggu persetujuan atau sudah selesai yang bisa dibatalkan'
    );
    if (doc.status === TRANSFER_STATUS.POSTED) {
      await common.assertPeriodOpen(doc.postedAt || doc.transactionDate, site);
      await stockService.reverse({
        site,
        source: { type: STOCK_SOURCE.TRANSFER, id: doc._id },
        // dated today: a reversal cannot be dated before the movement that came after the transfer
        userId,
        session,
      });
    }
    doc.approvalStage = null;
    Object.assign(doc, { status: TRANSFER_STATUS.VOID, voidReason: reason, voidedAt: new Date(), voidedBy: userId });
    await doc.save({ session });
    return doc;
  });
  logger.info('Pindah barang dibatalkan', { id: transfer.id, by: userId });
  return transfer;
};

const lastApproval = (doc) =>
  doc.status === TRANSFER_STATUS.POSTED || (doc.status === TRANSFER_STATUS.VOID && doc.postedAt)
    ? (doc.approvals || [])[(doc.approvals || []).length - 1]
    : null;

/** One transfer with names of the warehouses and products, for the detail screen. */
const describeTransfers = async (site, docs, actor = null) => {
  const segregation = !isUnrestricted(actor);
  const userIds = [
    ...new Set(
      docs
        .flatMap((d) => [d.createdBy, d.rejectedBy, d.voidedBy, ...(d.approvals || []).map((a) => a.by)])
        .filter(Boolean)
        .map(String)
    ),
  ];
  const [warehouses, products, precision, users] = await Promise.all([
    Warehouse.find({ site, _id: { $in: docs.flatMap((d) => [d.fromWarehouse, d.toWarehouse]) } })
      .select('code name')
      .lean(),
    Product.find({ site, _id: { $in: docs.flatMap((d) => d.items.map((i) => i.product)) } })
      .setOptions({ autopopulate: false })
      .populate({ path: 'unit', select: 'name', options: { autopopulate: false } })
      .select('name sku unit')
      .lean(),
    settingService.getDecimalPrecision(site),
    userIds.length > 0
      ? User.find({ _id: { $in: userIds } })
          .setOptions({ autopopulate: false })
          .select('name email')
          .lean()
      : [],
  ]);
  const userOf = (id) => {
    const user = id ? users.find((u) => String(u._id) === String(id)) : null;
    return user ? { id: String(user._id), name: user.name || user.email } : null;
  };
  const warehouseOf = new Map(warehouses.map((w) => [String(w._id), { id: String(w._id), code: w.code, name: w.name }]));
  // a warehouse deleted after the document was made (before deleting was refused for used ones) still has a name to show
  const missing = [...new Set(docs.flatMap((d) => [d.fromWarehouse, d.toWarehouse]).map(String))].filter(
    (id) => !warehouseOf.has(id)
  );
  if (missing.length > 0) {
    const gone = await Warehouse.collection
      .find({ _id: { $in: missing.map((id) => new mongoose.Types.ObjectId(id)) } }, { projection: { code: 1, name: 1 } })
      .toArray();
    gone.forEach((w) => warehouseOf.set(String(w._id), { id: String(w._id), code: w.code, name: w.name, deleted: true }));
  }
  const productOf = new Map(products.map((p) => [String(p._id), p]));
  return docs.map((doc) => ({
    ...doc.toJSON(),
    ...(actor && engine.approvalView(doc, actor, { segregation })),
    createdByUser: userOf(doc.createdBy),
    rejectedByUser: userOf(doc.rejectedBy),
    voidedByUser: userOf(doc.voidedBy),
    // the approver is who gave the last approval, the day is when the stock moved
    approvedByUser: lastApproval(doc) ? userOf(lastApproval(doc).by) : null,
    approvedAt: lastApproval(doc) ? lastApproval(doc).at : null,
    approvalHistory: (doc.approvals || []).map((a) => ({ level: a.level, by: userOf(a.by), at: a.at, note: a.note })),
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

const getTransferDetail = async (transferId, site, actor = null) => {
  const doc = await getTransferById(transferId, site);
  const [detail] = await describeTransfers(site, [doc], actor);
  return detail;
};

/** Transfers of a site, newest first. Filters: status, warehouse (from or to), q (number), startDate, endDate. */
const getTransfers = async (site, query = {}, actor = null) => {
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
  return { ...result, results: await describeTransfers(site, result.results, actor) };
};

module.exports = {
  createTransfer,
  approveTransfer,
  rejectTransfer,
  voidTransfer,
  getTransferById,
  getTransferDetail,
  getTransfers,
};
