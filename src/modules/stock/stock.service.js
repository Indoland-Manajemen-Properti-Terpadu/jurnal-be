const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');
const calc = require('./stock.calc');
const { MOVEMENT_TYPE, QTY_PRECISION, STOCK_ERROR } = require('./stock.constant');
const { StockBalance } = require('./stockBalance.model');
const { StockMovement } = require('./stockMovement.model');
const { Product } = require('../product/product.model');
const { Warehouse } = require('../warehouse/warehouse.model');
const { assertNotFrozen } = require('./stock.freeze');

/**
 * Stock movements. Every function takes the `session` of the document that moves the stock and writes in it: the
 * movement, the balance and the document's journal commit or roll back together. Nothing here opens a transaction.
 * Two documents moving the same product and warehouse at once conflict on the balance; use `runInTransaction`, which
 * retries such a conflict.
 */

const idOf = (value) => (value && value._id ? value._id : value) || null;

/**
 * Run `work(session)` in a transaction and retry it when MongoDB reports a transient conflict (two documents moving
 * the same stock at once). `work` must be safe to run again, so do not send e-mails or call other systems in it.
 * @template T
 * @param {(session: ClientSession) => Promise<T>} work
 * @returns {Promise<T>}
 */
const runInTransaction = async (work) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    session.endSession();
  }
};

const describeLocation = async (site, product, warehouse, session) => {
  const [p, w] = await Promise.all([
    Product.findOne({ _id: product, site })
      .setOptions({ autopopulate: false })
      .select('name')
      .session(session || null),
    Warehouse.findOne({ _id: warehouse, site })
      .select('name')
      .session(session || null),
  ]);
  return `${p ? p.name : product} di ${w ? w.name : warehouse}`;
};

/** Turn a refused movement into an error for the user. */
const toApiError = async (error, { site, product, warehouse, quantity, onHand, session }) => {
  if (!(error instanceof calc.StockError)) return error;
  if (error.code === STOCK_ERROR.INSUFFICIENT_STOCK) {
    const where = await describeLocation(site, product, warehouse, session);
    const asked = quantity === undefined ? '' : `, diminta ${round(Math.abs(quantity), QTY_PRECISION)}`;
    return new ApiError(httpStatus.BAD_REQUEST, `Stok ${where} tidak mencukupi (tersedia ${onHand}${asked})`);
  }
  return new ApiError(httpStatus.BAD_REQUEST, error.message);
};

const loadBalance = async (site, product, warehouse, session) => {
  const doc = await StockBalance.findOne({ site, product, warehouse }).session(session);
  return doc || new StockBalance({ site, product, warehouse, quantity: 0, value: 0, avgCost: 0 });
};

/**
 * Write the new balance and the movement that caused it.
 */
const commit = async ({
  balance,
  next,
  movement,
  date,
  type,
  source,
  journalTransaction,
  reversalOf,
  costBreakdown,
  extra,
  bypassFreeze,
  userId,
  session,
}) => {
  // a warehouse being counted takes no movement; the opname's own posting passes `bypassFreeze`
  if (!bypassFreeze) await assertNotFrozen(balance.site, balance.warehouse, session);
  if (type !== MOVEMENT_TYPE.OPENING && calc.isBackdated(date, balance.lastMovementDate)) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Tanggal pergerakan stok tidak boleh lebih awal dari pergerakan stok terakhir produk ini di gudang yang sama'
    );
  }
  const last = balance.lastMovementDate;
  balance.set({
    quantity: next.quantity,
    value: next.value,
    avgCost: next.avgCost,
    lastMovementDate: last && new Date(last) > new Date(date) ? last : date,
  });
  await balance.save({ session });
  const [doc] = await StockMovement.create(
    [
      {
        site: balance.site,
        product: balance.product,
        warehouse: balance.warehouse,
        movementDate: date,
        type,
        quantity: movement.quantity,
        unitCost: movement.unitCost,
        value: movement.value,
        runningQty: next.quantity,
        runningValue: next.value,
        avgCost: next.avgCost,
        costBreakdown: costBreakdown || undefined,
        ...(extra || {}),
        sourceType: source.type,
        sourceId: source.id,
        sourceItemId: source.itemId,
        journalTransaction: journalTransaction || undefined,
        isReversal: !!reversalOf,
        reversalOf: reversalOf || undefined,
        createdBy: userId,
      },
    ],
    { session }
  );
  // Opening stock may predate transfers. Keep booked amounts intact and rebuild
  // only the derived running figures used by historical cards and balances.
  if (type === MOVEMENT_TYPE.OPENING && last && new Date(last) >= new Date(date)) {
    const history = await StockMovement.find({ site: balance.site, warehouse: balance.warehouse, product: balance.product })
      .sort({ movementDate: 1, createdAt: 1, _id: 1 })
      .session(session)
      .lean();
    let running = { quantity: 0, value: 0 };
    const updates = [];
    history.forEach((row) => {
      running = calc.applyDelta(running, row);
      if (row.runningQty !== running.quantity || row.runningValue !== running.value || row.avgCost !== running.avgCost) {
        updates.push({
          updateOne: {
            filter: { _id: row._id },
            update: { $set: { runningQty: running.quantity, runningValue: running.value, avgCost: running.avgCost } },
            timestamps: false,
          },
        });
      }
    });
    if (updates.length) await StockMovement.bulkWrite(updates, { session });
  }
  return doc;
};

/**
 * Bring stock in (goods receipt, transfer in, adjustment in, opening). Recalculates the average cost.
 * @param {Object} params
 * @param {string} params.site
 * @param {string} params.product
 * @param {string} params.warehouse
 * @param {number} params.quantity - positive
 * @param {number} params.value - value of the whole quantity (>= 0), the same amount the document debits to inventory
 * @param {Date} params.date
 * @param {string} [params.type] - a `MOVEMENT_TYPE`, default `RECEIPT`
 * @param {{type: string, id: string, itemId?: string}} params.source - document and line that cause the movement
 * @param {string} [params.journalTransaction]
 * @param {{dpp: number, freight: number, vat: number}} [params.costBreakdown] - what `value` is made of, for the tooltip
 * @param {Object} [params.extra] - more fields of the movement (stock opname: adjustmentReason, adjustmentAccount)
 * @param {boolean} [params.bypassFreeze] - only the opname that froze the warehouse may post into it
 * @param {string} [params.userId]
 * @param {ClientSession} params.session
 * @returns {Promise<StockMovement>}
 */
const receive = async ({
  site,
  product,
  warehouse,
  quantity,
  value,
  date,
  type = MOVEMENT_TYPE.RECEIPT,
  source,
  journalTransaction,
  costBreakdown,
  extra,
  bypassFreeze,
  userId,
  session,
}) => {
  const balance = await loadBalance(site, product, warehouse, session);
  try {
    const { balance: next, movement } = calc.receive(balance, { quantity, value });
    return await commit({
      balance,
      next,
      movement,
      date,
      type,
      source,
      journalTransaction,
      costBreakdown,
      extra,
      bypassFreeze,
      userId,
      session,
    });
  } catch (error) {
    throw await toApiError(error, { site, product, warehouse, quantity, onHand: balance.quantity, session });
  }
};

/**
 * Take stock out at the average cost (sale, purchase return, transfer out, adjustment out). Refuses when the
 * warehouse does not hold enough: stock never goes negative.
 * @param {Object} params - as `receive`, without `value` (the value is worked out)
 * @returns {Promise<StockMovement>} the movement; its `quantity` and `value` are negative, `unitCost` is the cost taken out
 * @throws {ApiError} 400 when the stock is not enough
 */
const issue = async ({
  site,
  product,
  warehouse,
  quantity,
  date,
  type = MOVEMENT_TYPE.SALE,
  source,
  journalTransaction,
  unitCost,
  extra,
  bypassFreeze,
  userId,
  session,
}) => {
  const balance = await loadBalance(site, product, warehouse, session);
  try {
    const { balance: next, movement } = calc.issue(balance, quantity, { unitCost });
    return await commit({
      balance,
      next,
      movement,
      date,
      type,
      source,
      journalTransaction,
      extra,
      bypassFreeze,
      userId,
      session,
    });
  } catch (error) {
    throw await toApiError(error, { site, product, warehouse, quantity, onHand: balance.quantity, session });
  }
};

/**
 * After a journal was voided, the reversal movements that copied its id point at the journal that undid it (the
 * reversal journal), so the journal icon of a "Pembatalan" row opens the reversal and not the original.
 */
const pointReversalsToJournal = async ({ site, source, from, to, session }) => {
  if (!from || !to) return;
  await StockMovement.updateMany(
    { site, sourceType: source.type, sourceId: source.id, isReversal: true, journalTransaction: from },
    { $set: { journalTransaction: to } },
    { session }
  );
};

/**
 * Undo every movement of a document (or of one line of it) with the opposite movement of the same quantity and
 * value, so the reversed journal and the stock value stay equal. A movement already undone is skipped, so calling it
 * again does nothing. Refused when it would take stock that was already used (the balance would go negative).
 * @param {Object} params
 * @param {string} params.site
 * @param {{type: string, id: string, itemId?: string}} params.source
 * @param {Date} [params.date] - date of the reversal, default now
 * @param {string} [params.userId]
 * @param {ClientSession} params.session
 * @returns {Promise<StockMovement[]>} the reversal movements made
 */
const reverse = async ({ site, source, date, userId, session }) => {
  const filter = { site, sourceType: source.type, sourceId: source.id, isReversal: false };
  if (source.itemId) filter.sourceItemId = source.itemId;
  const originals = await StockMovement.find(filter).sort({ createdAt: -1 }).session(session);
  if (originals.length === 0) return [];
  const done = new Set(
    (await StockMovement.find({ reversalOf: { $in: originals.map((m) => m._id) } }, 'reversalOf').session(session)).map(
      (m) => String(m.reversalOf)
    )
  );

  const made = [];
  // newest first, so the stock comes out in the opposite order it came in
  // eslint-disable-next-line no-restricted-syntax
  for (const original of originals) {
    if (!done.has(String(original._id))) {
      // eslint-disable-next-line no-await-in-loop
      const balance = await loadBalance(site, idOf(original.product), idOf(original.warehouse), session);
      try {
        const { balance: next, movement } = calc.reverse(balance, original);
        made.push(
          // eslint-disable-next-line no-await-in-loop
          await commit({
            balance,
            next,
            movement,
            date: date || new Date(),
            type: MOVEMENT_TYPE.REVERSAL,
            source: { type: original.sourceType, id: original.sourceId, itemId: original.sourceItemId },
            journalTransaction: original.journalTransaction,
            reversalOf: original._id,
            userId,
            session,
          })
        );
      } catch (error) {
        // eslint-disable-next-line no-await-in-loop
        const converted = await toApiError(error, {
          site,
          product: idOf(original.product),
          warehouse: idOf(original.warehouse),
          onHand: balance.quantity,
          session,
        });
        if (converted instanceof ApiError && converted.statusCode === httpStatus.BAD_REQUEST) {
          throw new ApiError(httpStatus.BAD_REQUEST, `Stok sudah terpakai, tidak bisa dibatalkan. ${converted.message}`);
        }
        throw converted;
      }
    }
  }
  if (made.length > 0) logger.info('Pergerakan stok dibalik', { source: `${source.type}:${source.id}`, count: made.length });
  return made;
};

/**
 * Balance of a product in a warehouse (zero when it never had stock).
 */
const getBalance = async (site, product, warehouse, { session } = {}) => {
  const doc = await StockBalance.findOne({ site, product, warehouse }).session(session || null);
  return doc ? { quantity: doc.quantity, value: doc.value, avgCost: doc.avgCost } : { quantity: 0, value: 0, avgCost: 0 };
};

module.exports = { runInTransaction, receive, issue, reverse, getBalance, pointReversalsToJournal };
