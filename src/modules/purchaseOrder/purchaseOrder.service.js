const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { PurchaseOrder } = require('./purchaseOrder.model');
const { PO_STATUS, PO_EDITABLE_STATUSES, PO_CLOSABLE_STATUSES, PO_VOIDABLE_STATUSES } = require('./purchaseOrder.constant');
const { PurchaseRequest } = require('../purchaseRequest/purchaseRequest.model');
const { PR_STATUS, PROCUREMENT_MODE } = require('../purchaseRequest/purchaseRequest.constant');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const engine = require('../approval/approval.engine');
const approvalService = require('../approval/approval.service');
const common = require('../purchase/purchase.common');
const warehouseService = require('../warehouse/warehouse.service');

const SORTABLE = ['transactionDate', 'createdAt', 'transactionNumber', 'finalAmount'];

const idOf = (value) => (value && value._id ? value._id : value) || null;

const priceOrder = (data, site) => common.priceDocument(data, site);

const getPurchaseOrderById = async (orderId, site, { session } = {}) => {
  const doc = await PurchaseOrder.findOne({ _id: orderId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Purchase order tidak ditemukan');
  return doc;
};

/**
 * Lines of a new PO from its PR: the lines of the chosen quotation, or the PR items for a PR without quotation.
 * `overrides` give the negotiated price and the tax of a PR item.
 */
const buildItemsFromRequest = (pr, overrides = []) => {
  const overrideOf = new Map(overrides.map((o) => [String(o.requestItem), o]));
  const prItems = new Map(pr.items.map((i) => [String(i._id), i]));
  overrides.forEach((o) => {
    if (!prItems.has(String(o.requestItem))) throw new ApiError(httpStatus.BAD_REQUEST, 'Item tidak ada di PR');
  });

  let lines;
  if (pr.procurementMode === PROCUREMENT_MODE.WITH_QUOTATION) {
    const quotation = pr.quotations.find((q) => String(q._id) === String(pr.selectedQuotation));
    lines = quotation.items.map((q) => ({ requestItem: q.requestItem, quantity: q.quantity, unitPrice: q.unitPrice }));
  } else {
    // a PR carries no price: it comes from the request body
    lines = pr.items.map((i) => ({ requestItem: i._id, quantity: i.quantity }));
  }

  return lines.map((line) => {
    const prItem = prItems.get(String(line.requestItem));
    const override = overrideOf.get(String(line.requestItem)) || {};
    const unitPrice = override.unitPrice ?? line.unitPrice;
    if (unitPrice === undefined || unitPrice === null)
      throw new ApiError(httpStatus.BAD_REQUEST, 'Harga satuan wajib diisi untuk setiap item PO');
    return {
      requestItem: line.requestItem,
      product: idOf(prItem.product),
      description: prItem.description,
      quantity: line.quantity,
      unit: idOf(prItem.unit),
      unitPrice,
      tax: override.tax || null,
    };
  });
};

/**
 * Make a PO from an approved PR (and, with quotations, from the chosen vendor). The PR becomes CONVERTED.
 * @param {Object} data - validated body
 * @param {string} site
 * @param {string} userId
 * @returns {Promise<PurchaseOrder>}
 */
const createPurchaseOrder = async (data, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const pr = await PurchaseRequest.findOne({ _id: data.purchaseRequest, site }).session(session);
    if (!pr) throw new ApiError(httpStatus.NOT_FOUND, 'Purchase request tidak ditemukan');
    const needed = pr.procurementMode === PROCUREMENT_MODE.WITH_QUOTATION ? PR_STATUS.VENDOR_SELECTED : PR_STATUS.APPROVED;
    common.assertStatus(
      pr,
      [needed],
      needed === PR_STATUS.VENDOR_SELECTED
        ? 'PR dengan penawaran harus dipilih vendornya dulu sebelum dibuat PO'
        : 'Hanya PR yang sudah disetujui yang bisa dibuat PO'
    );

    let vendorId = data.vendor;
    if (pr.procurementMode === PROCUREMENT_MODE.WITH_QUOTATION) {
      const quotation = pr.quotations.find((q) => String(q._id) === String(pr.selectedQuotation));
      vendorId = idOf(quotation.vendor);
    } else if (!vendorId) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Vendor wajib diisi untuk PR tanpa penawaran');
    }
    const vendor = await common.getSupplier(vendorId, site);

    await common.assertAccountInSite(data.withholdingAccount, site);
    // an active warehouse of the site, or none
    if (data.warehouse) await warehouseService.resolveWarehouse(site, data.warehouse, session);
    const lines = buildItemsFromRequest(pr, data.items);
    await common.assertItemReferences(lines, site);
    const priced = await priceOrder({ ...data, items: lines }, site);

    const transactionNumber = await generatePurchaseNumber(site, 'purchaseOrder', { session });
    const { items: _ignored, ...header } = data;
    const [order] = await PurchaseOrder.create(
      [
        {
          ...header,
          ...priced,
          site,
          vendor: vendor._id,
          // the vendor's `defaultPaymentTerm` is a number of days, not a payment term: the bill uses it for the due date
          warehouse: data.warehouse || null,
          paymentTerm: data.paymentTerm || null,
          withholdingAccount: data.withholdingAccount || null,
          transactionNumber,
          status: PO_STATUS.DRAFT,
          createdBy: userId,
          updatedBy: userId,
        },
      ],
      { session }
    );

    pr.status = PR_STATUS.CONVERTED;
    pr.purchaseOrder = order._id;
    pr.updatedBy = userId;
    await pr.save({ session });

    await session.commitTransaction();
    logger.info('Purchase order dibuat dari PR', { id: order.id, transactionNumber, purchaseRequest: pr.id });
    return order;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * List POs with filters and pagination.
 */
const getPurchaseOrders = async (site, query = {}) => {
  const filter = { site };
  if (query.status) filter.status = query.status;
  if (query.vendor) filter.vendor = query.vendor;
  if (query.search) Object.assign(filter, common.numberSearch(query.search));
  if (query.startDate || query.endDate) {
    filter.transactionDate = {};
    if (query.startDate) filter.transactionDate.$gte = new Date(query.startDate);
    if (query.endDate) filter.transactionDate.$lte = new Date(query.endDate);
  }
  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const sortBy = `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`;
  return PurchaseOrder.paginate(filter, { sortBy, page: query.page, limit: query.limit, autopopulate: true });
};

/**
 * Update a PO that is still a draft or was rejected; the totals are calculated again.
 */
const updatePurchaseOrder = async (orderId, data, site, userId) => {
  const doc = await getPurchaseOrderById(orderId, site);
  common.assertStatus(doc, PO_EDITABLE_STATUSES, 'Hanya PO berstatus draft atau ditolak yang bisa diubah');

  const { items, vendor, ...rest } = data;
  if (vendor) {
    await common.getSupplier(vendor, site);
    doc.vendor = vendor;
  }
  Object.assign(doc, rest);
  if (data.warehouse !== undefined) {
    if (data.warehouse) await warehouseService.resolveWarehouse(site, data.warehouse);
    doc.warehouse = data.warehouse || null;
  }
  if (data.withholdingAccount !== undefined) {
    await common.assertAccountInSite(data.withholdingAccount, site);
    doc.withholdingAccount = data.withholdingAccount || null;
  }

  const source = items
    ? items.map((i) => ({ ...i, product: i.product || null, unit: i.unit || null, tax: i.tax || null }))
    : doc.items.map((i) => ({
        requestItem: i.requestItem,
        product: idOf(i.product),
        description: i.description,
        quantity: i.quantity,
        unit: idOf(i.unit),
        unitPrice: i.unitPrice,
        tax: idOf(i.tax),
      }));
  if (items) await common.assertItemReferences(source, site);
  const priced = await priceOrder(
    {
      items: source,
      isPriceIncludeTax: doc.isPriceIncludeTax,
      discountType: doc.discountType,
      discountValue: doc.discountValue,
      withholdingType: doc.withholdingType,
      withholdingValue: doc.withholdingValue,
    },
    site
  );
  Object.assign(doc, priced);
  doc.updatedBy = userId;
  return doc.save();
};

/** Send a draft or rejected PO to approval. */
const submitPurchaseOrder = async (orderId, site, userId) => {
  const doc = await getPurchaseOrderById(orderId, site);
  common.assertStatus(doc, PO_EDITABLE_STATUSES, 'Hanya PO berstatus draft atau ditolak yang bisa diajukan');
  if (doc.items.length === 0) throw new ApiError(httpStatus.BAD_REQUEST, 'PO harus memiliki minimal satu item');
  engine.submitForApproval(doc, await approvalService.getPlanFor(site, 'PURCHASE_ORDER', doc.finalAmount));
  doc.status = PO_STATUS.PENDING_APPROVAL;
  doc.updatedBy = userId;
  await doc.save();
  logger.info('Purchase order diajukan', { id: doc.id, transactionNumber: doc.transactionNumber });
  return doc;
};

/** Approve the waiting level; the PO is APPROVED after the last level. */
const approvePurchaseOrder = async (orderId, site, actor, note) => {
  const doc = await getPurchaseOrderById(orderId, site);
  common.assertStatus(doc, [PO_STATUS.PENDING_APPROVAL], 'PO tidak sedang menunggu persetujuan');
  const isLast = engine.recordApproval(doc, actor, note, {
    segregation: await common.getSegregationOfDuties(site),
  });
  if (isLast) doc.status = PO_STATUS.APPROVED;
  doc.updatedBy = actor.id;
  await doc.save();
  logger.info('Purchase order disetujui', { id: doc.id, by: actor.id, final: isLast });
  return doc;
};

/** Reject the PO; it goes back to its maker (REJECTED). */
const rejectPurchaseOrder = async (orderId, site, actor, reason) => {
  const doc = await getPurchaseOrderById(orderId, site);
  common.assertStatus(doc, [PO_STATUS.PENDING_APPROVAL], 'PO tidak sedang menunggu persetujuan');
  engine.recordRejection(doc, actor, reason, { segregation: await common.getSegregationOfDuties(site) });
  doc.status = PO_STATUS.REJECTED;
  doc.updatedBy = actor.id;
  await doc.save();
  logger.info('Purchase order ditolak', { id: doc.id, by: actor.id });
  return doc;
};

/** Close a PO: nothing more will be received against it. */
const closePurchaseOrder = async (orderId, site, userId) => {
  const doc = await getPurchaseOrderById(orderId, site);
  common.assertStatus(doc, PO_CLOSABLE_STATUSES, 'PO pada status ini tidak bisa ditutup');
  doc.status = PO_STATUS.CLOSED;
  doc.closedAt = new Date();
  doc.updatedBy = userId;
  await doc.save();
  logger.info('Purchase order ditutup', { id: doc.id, by: userId });
  return doc;
};

/**
 * Void a PO that has no goods received and no bill. Its PR goes back to where it was
 * (APPROVED, or VENDOR_SELECTED with quotations) so a new PO can be made.
 */
const voidPurchaseOrder = async (orderId, reason, site, userId) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchaseOrderById(orderId, site, { session });
    common.assertStatus(doc, PO_VOIDABLE_STATUSES, 'PO pada status ini tidak bisa dibatalkan');
    if (doc.items.some((i) => i.receivedQty > 0 || i.billedQty > 0)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Batalkan penerimaan dan tagihan PO ini terlebih dahulu');
    }
    doc.status = PO_STATUS.VOID;
    doc.approvalStage = null;
    doc.voidReason = reason;
    doc.updatedBy = userId;
    await doc.save({ session });

    const pr = await PurchaseRequest.findOne({ _id: doc.purchaseRequest, site }).session(session);
    if (pr && String(pr.purchaseOrder) === String(doc._id)) {
      pr.status = pr.selectedQuotation ? PR_STATUS.VENDOR_SELECTED : PR_STATUS.APPROVED;
      pr.purchaseOrder = null;
      pr.updatedBy = userId;
      await pr.save({ session });
    }

    await session.commitTransaction();
    logger.info('Purchase order dibatalkan', { id: doc.id, by: userId });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** Add uploaded files to a PO that is not closed or void. */
const addPurchaseOrderAttachments = async (orderId, files, site) => {
  const doc = await getPurchaseOrderById(orderId, site);
  if ([PO_STATUS.VOID, PO_STATUS.CLOSED].includes(doc.status)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Lampiran tidak bisa ditambahkan pada status ini');
  }
  return common.addAttachments(doc, files, site);
};

module.exports = {
  getPurchaseOrderById,
  createPurchaseOrder,
  getPurchaseOrders,
  updatePurchaseOrder,
  submitPurchaseOrder,
  approvePurchaseOrder,
  rejectPurchaseOrder,
  closePurchaseOrder,
  voidPurchaseOrder,
  addPurchaseOrderAttachments,
};
