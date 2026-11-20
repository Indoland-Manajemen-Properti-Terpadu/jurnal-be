const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');
const { GoodsReceipt } = require('./goodsReceipt.model');
const { GR_STATUS } = require('./goodsReceipt.constant');
const { buildReceiptJournalLines } = require('./goodsReceipt.journal');
const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { PO_STATUS, PO_RECEIVABLE_STATUSES } = require('../purchaseOrder/purchaseOrder.constant');
const { JOURNAL_SOURCE } = require('../purchase/purchase.constant');
const { proportionalAmount } = require('../purchase/purchase.calc');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const { resolveItemAccounts } = require('../purchase/purchaseAccounts');
const journalService = require('../journal/journal.service');
const common = require('../purchase/purchase.common');
const stockService = require('../stock/stock.service');
const { STOCK_SOURCE } = require('../stock/stock.constant');
const warehouseService = require('../warehouse/warehouse.service');

const SORTABLE = ['transactionDate', 'createdAt', 'transactionNumber'];
// quantities may have decimals; compare them with a tolerance
const QTY_PRECISION = 4;

const idOf = (value) => (value && value._id ? value._id : value) || null;

/** PO status that follows from the quantities received so far. */
const statusAfterReceipt = (items) => {
  if (items.every((i) => round(i.receivedQty, QTY_PRECISION) >= round(i.quantity, QTY_PRECISION))) {
    return PO_STATUS.RECEIVED;
  }
  return items.some((i) => i.receivedQty > 0) ? PO_STATUS.PARTIAL_RECEIVED : PO_STATUS.APPROVED;
};

/**
 * Value of the received quantity of a PO item: the PO amount (price x quantity, without tax and discount) in
 * proportion. Worked out on the running total, so receipts in parts add up to the PO amount exactly.
 */
const accruedTarget = (poItem) => proportionalAmount(poItem.amount, poItem.quantity, poItem.receivedQty);

const getGoodsReceiptById = async (receiptId, site, { session } = {}) => {
  const doc = await GoodsReceipt.findOne({ _id: receiptId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Penerimaan barang tidak ditemukan');
  return doc;
};

/**
 * Receive goods or services against an approved PO. Updates the received quantity of the PO and, because the
 * goods belong to the company before the vendor's bill arrives, posts the received value as an expense or
 * inventory against `Hutang Belum Ditagih` (unbilled payable), all in one transaction. The bill later clears the
 * accrual. Stocked products also bring their quantity and the same value into a warehouse (`stock.receive`), so the
 * stock value equals what is debited to the inventory account.
 * @param {Object} data - validated body
 * @param {string} site
 * @param {string} userId
 * @returns {Promise<GoodsReceipt>}
 */
const createGoodsReceipt = async (data, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const po = await PurchaseOrder.findOne({ _id: data.purchaseOrder, site }).session(session);
    if (!po) throw new ApiError(httpStatus.NOT_FOUND, 'Purchase order tidak ditemukan');
    common.assertStatus(po, PO_RECEIVABLE_STATUSES, 'Penerimaan hanya bisa untuk PO yang sudah disetujui dan belum ditutup');

    const seen = new Set();
    const items = data.items.map((line) => {
      const poItem = po.items.id(line.purchaseOrderItem);
      if (!poItem) throw new ApiError(httpStatus.BAD_REQUEST, 'Item tidak ada di PO');
      if (seen.has(String(poItem._id))) throw new ApiError(httpStatus.BAD_REQUEST, 'Item PO tidak boleh dobel');
      seen.add(String(poItem._id));
      const remaining = round(poItem.quantity - poItem.receivedQty, QTY_PRECISION);
      if (round(line.receivedQty, QTY_PRECISION) > remaining) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          `Jumlah diterima melebihi sisa PO (sisa ${remaining}) untuk item ${poItem.description || poItem._id}`
        );
      }
      poItem.receivedQty = round(poItem.receivedQty + line.receivedQty, QTY_PRECISION);
      const accrualAmount = Math.max(0, round(accruedTarget(poItem) - poItem.accruedAmount, 2));
      poItem.accruedAmount = round(poItem.accruedAmount + accrualAmount, 2);
      return {
        purchaseOrderItem: poItem._id,
        product: idOf(poItem.product),
        description: poItem.description,
        unit: idOf(poItem.unit),
        receivedQty: line.receivedQty,
        accrualAmount,
      };
    });
    po.status = statusAfterReceipt(po.items);
    po.updatedBy = userId;
    await po.save({ session });

    // the accrual journal: found before the receipt is made so a closed period stops the whole receipt
    const accounts = await resolveItemAccounts(
      items.map((i) => ({ product: i.product, tax: null, taxAmount: 0 })),
      site,
      session
    );
    const accrued = items.some((i) => i.accrualAmount > 0);
    const accrualAccount = accrued ? await common.getMappedAccount(site, 'purchase_unbilled_payable') : null;
    const description = 'Penerimaan barang (hutang belum ditagih)';
    let transactionDetail;
    try {
      transactionDetail = buildReceiptJournalLines({
        items: items.map((item, index) => ({ account: accounts[index].expenseAccount, amount: item.accrualAmount })),
        accrualAccount,
        description,
      });
    } catch (error) {
      throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, error.message);
    }
    if (transactionDetail.length > 0) await common.assertPeriodOpen(data.transactionDate, site);

    const stocked = accounts.some((account) => account.isInventory);
    const warehouse = stocked
      ? await warehouseService.resolveWarehouse(site, data.warehouse || idOf(po.warehouse), session)
      : null;

    const transactionNumber = await generatePurchaseNumber(site, 'goodsReceipt', { session });
    const [receipt] = await GoodsReceipt.create(
      [
        {
          site,
          transactionNumber,
          transactionDate: data.transactionDate,
          purchaseOrder: po._id,
          vendor: idOf(po.vendor),
          warehouse: warehouse ? warehouse._id : null,
          deliveryNote: data.deliveryNote,
          memo: data.memo,
          items,
          status: GR_STATUS.POSTED,
          createdBy: userId,
          updatedBy: userId,
        },
      ],
      { session }
    );

    if (transactionDetail.length > 0) {
      const journal = await journalService.createJournalTransaction(
        {
          site,
          transactionDate: data.transactionDate,
          notes: `${description} ${transactionNumber}`,
          transactionDetail,
          sourceType: JOURNAL_SOURCE.RECEIPT,
          sourceId: receipt._id,
        },
        session,
        userId
      );
      receipt.journalTransaction = journal._id;
      await receipt.save({ session });
    }

    // one line after the other: each reads the balance the one before wrote
    await receipt.items.reduce(
      (previous, line, index) =>
        previous.then(() =>
          accounts[index].isInventory
            ? stockService.receive({
                site,
                product: idOf(line.product),
                warehouse: warehouse._id,
                quantity: line.receivedQty,
                value: line.accrualAmount,
                date: data.transactionDate,
                source: { type: STOCK_SOURCE.RECEIPT, id: receipt._id, itemId: line._id },
                journalTransaction: receipt.journalTransaction || undefined,
                userId,
                session,
              })
            : null
        ),
      Promise.resolve()
    );

    await session.commitTransaction();
    logger.info('Penerimaan barang dicatat', {
      id: receipt.id,
      transactionNumber,
      purchaseOrder: po.id,
      journal: receipt.journalTransaction ? String(receipt.journalTransaction) : null,
    });
    return receipt;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * List receipts with filters and pagination.
 */
const getGoodsReceipts = async (site, query = {}) => {
  const filter = { site };
  if (query.status) filter.status = query.status;
  if (query.purchaseOrder) filter.purchaseOrder = query.purchaseOrder;
  if (query.vendor) filter.vendor = query.vendor;
  if (query.search) Object.assign(filter, common.numberSearch(query.search));
  if (query.startDate || query.endDate) {
    filter.transactionDate = {};
    if (query.startDate) filter.transactionDate.$gte = new Date(query.startDate);
    if (query.endDate) filter.transactionDate.$lte = new Date(query.endDate);
  }
  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const sortBy = `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`;
  return GoodsReceipt.paginate(filter, { sortBy, page: query.page, limit: query.limit, autopopulate: true });
};

/**
 * Void a receipt: the received quantities and the accrual are taken back from the PO and the accrual journal
 * is reversed. Not possible once a bill covers the goods (void the bill first) or when the PO is closed or void.
 */
const voidGoodsReceipt = async (receiptId, reason, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const receipt = await getGoodsReceiptById(receiptId, site, { session });
    common.assertStatus(receipt, [GR_STATUS.POSTED], 'Penerimaan sudah dibatalkan');

    const po = await PurchaseOrder.findOne({ _id: receipt.purchaseOrder, site }).session(session);
    if (!po) throw new ApiError(httpStatus.NOT_FOUND, 'Purchase order tidak ditemukan');
    common.assertStatus(po, PO_RECEIVABLE_STATUSES.concat(PO_STATUS.RECEIVED), 'PO sudah ditutup atau dibatalkan');

    receipt.items.forEach((line) => {
      const poItem = po.items.id(line.purchaseOrderItem);
      const remaining = round(poItem.receivedQty - line.receivedQty, QTY_PRECISION);
      const accrued = round(poItem.accruedAmount - line.accrualAmount, 2);
      if (remaining < round(poItem.billedQty, QTY_PRECISION) || accrued < poItem.accrualClearedAmount) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Barang sudah ditagih. Batalkan tagihan vendor terlebih dahulu');
      }
      poItem.receivedQty = remaining;
      poItem.accruedAmount = Math.max(0, accrued);
    });
    po.status = statusAfterReceipt(po.items);
    po.updatedBy = userId;
    await po.save({ session });

    // the stock that came in is taken out again; refused when it was used meanwhile
    await stockService.reverse({ site, source: { type: STOCK_SOURCE.RECEIPT, id: receipt._id }, userId, session });

    if (receipt.journalTransaction) {
      await common.assertPeriodOpen(receipt.transactionDate, site);
      await journalService.voidJournalTransaction(receipt.journalTransaction, userId, {
        session,
        bypassSourceBlock: true,
      });
    }

    receipt.status = GR_STATUS.VOID;
    receipt.voidReason = reason;
    receipt.updatedBy = userId;
    await receipt.save({ session });

    await session.commitTransaction();
    logger.info('Penerimaan barang dibatalkan', { id: receipt.id, by: userId });
    return receipt;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** Add uploaded files to a posted receipt. */
const addGoodsReceiptAttachments = async (receiptId, files, site) => {
  const doc = await getGoodsReceiptById(receiptId, site);
  common.assertStatus(doc, [GR_STATUS.POSTED], 'Lampiran tidak bisa ditambahkan pada penerimaan yang dibatalkan');
  return common.addAttachments(doc, files, site);
};

module.exports = {
  getGoodsReceiptById,
  createGoodsReceipt,
  getGoodsReceipts,
  voidGoodsReceipt,
  addGoodsReceiptAttachments,
};
