const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { round } = require('../../utils/math');
const { PurchaseRequest } = require('./purchaseRequest.model');
const { PR_STATUS, PROCUREMENT_MODE, PR_EDITABLE_STATUSES, PR_CANCELLABLE_STATUSES } = require('./purchaseRequest.constant');
const { APPROVAL_DOC } = require('../purchase/purchase.constant');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const approval = require('../purchase/purchaseApproval.common');
const common = require('../purchase/purchase.common');

const SORTABLE = ['transactionDate', 'createdAt', 'transactionNumber'];

/** Every item needs a product or a description (services have no product). */
const assertItems = (items) => {
  if (!items || items.length === 0) throw new ApiError(httpStatus.BAD_REQUEST, 'PR harus memiliki minimal satu item');
  items.forEach((item, index) => {
    if (!item.product && !(item.description || '').trim()) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Item ${index + 1}: pilih produk atau isi deskripsi`);
    }
  });
};

const normalizeItems = (items) =>
  items.map((item) => ({
    ...item,
    product: item.product || null,
    unit: item.unit || null,
    description: item.description || '',
  }));

/**
 * Get a PR of the site.
 * @param {string} requestId
 * @param {string} site
 * @param {Object} [options]
 * @param {ClientSession} [options.session]
 * @returns {Promise<PurchaseRequest>}
 */
const getPurchaseRequestById = async (requestId, site, { session } = {}) => {
  const doc = await PurchaseRequest.findOne({ _id: requestId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Purchase request tidak ditemukan');
  return doc;
};

/**
 * Create a PR in DRAFT status.
 * @param {Object} data - validated body
 * @param {string} site
 * @param {string} userId
 * @returns {Promise<PurchaseRequest>}
 */
const createPurchaseRequest = async (data, site, userId) => {
  assertItems(data.items);
  await common.assertItemReferences(data.items, site);

  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const transactionNumber = await generatePurchaseNumber(site, 'purchaseRequest', { session });
    const [doc] = await PurchaseRequest.create(
      [
        {
          ...data,
          items: normalizeItems(data.items),
          site,
          transactionNumber,
          status: PR_STATUS.DRAFT,
          createdBy: userId,
          updatedBy: userId,
        },
      ],
      { session }
    );
    await session.commitTransaction();
    logger.info('Purchase request dibuat', { id: doc.id, transactionNumber });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * List PRs with filters and pagination.
 * @param {string} site
 * @param {Object} query
 * @returns {Promise<QueryResult>}
 */
const getPurchaseRequests = async (site, query = {}) => {
  const filter = { site };
  if (query.status) filter.status = query.status;
  if (query.procurementMode) filter.procurementMode = query.procurementMode;
  if (query.search) Object.assign(filter, common.numberSearch(query.search));
  if (query.startDate || query.endDate) {
    filter.transactionDate = {};
    if (query.startDate) filter.transactionDate.$gte = new Date(query.startDate);
    if (query.endDate) filter.transactionDate.$lte = new Date(query.endDate);
  }
  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const sortBy = `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`;
  return PurchaseRequest.paginate(filter, { sortBy, page: query.page, limit: query.limit, autopopulate: true });
};

/**
 * Update a PR that is still a draft or was rejected.
 * @returns {Promise<PurchaseRequest>}
 */
const updatePurchaseRequest = async (requestId, data, site, userId) => {
  const doc = await getPurchaseRequestById(requestId, site);
  common.assertStatus(doc, PR_EDITABLE_STATUSES, 'Hanya PR berstatus draft atau ditolak yang bisa diubah');
  if (data.items) {
    assertItems(data.items);
    await common.assertItemReferences(data.items, site);
  }
  const { items, ...rest } = data;
  Object.assign(doc, rest);
  if (items) doc.items = normalizeItems(items);
  doc.updatedBy = userId;
  return doc.save();
};

/**
 * Send a draft or rejected PR to approval.
 * @returns {Promise<PurchaseRequest>}
 */
const submitPurchaseRequest = async (requestId, site, userId) => {
  const doc = await getPurchaseRequestById(requestId, site);
  common.assertStatus(doc, PR_EDITABLE_STATUSES, 'Hanya PR berstatus draft atau ditolak yang bisa diajukan');
  assertItems(doc.items);
  approval.submitForApproval(doc, APPROVAL_DOC.PR);
  doc.status = PR_STATUS.PENDING_APPROVAL;
  doc.updatedBy = userId;
  await doc.save();
  logger.info('Purchase request diajukan', { id: doc.id, transactionNumber: doc.transactionNumber });
  return doc;
};

/**
 * Approve the waiting level; the PR is APPROVED after the last level.
 * @param {Object} actor - `req.user`
 * @returns {Promise<PurchaseRequest>}
 */
const approvePurchaseRequest = async (requestId, site, actor, note) => {
  const doc = await getPurchaseRequestById(requestId, site);
  common.assertStatus(doc, [PR_STATUS.PENDING_APPROVAL], 'PR tidak sedang menunggu persetujuan');
  const isLast = approval.recordApproval(doc, APPROVAL_DOC.PR, actor, note, {
    segregation: await common.getSegregationOfDuties(site),
  });
  if (isLast) doc.status = PR_STATUS.APPROVED;
  doc.updatedBy = actor.id;
  await doc.save();
  logger.info('Purchase request disetujui', { id: doc.id, by: actor.id, final: isLast });
  return doc;
};

/**
 * Reject the PR; it goes back to its maker (REJECTED) to be revised and sent again.
 * @returns {Promise<PurchaseRequest>}
 */
const rejectPurchaseRequest = async (requestId, site, actor, reason) => {
  const doc = await getPurchaseRequestById(requestId, site);
  common.assertStatus(doc, [PR_STATUS.PENDING_APPROVAL], 'PR tidak sedang menunggu persetujuan');
  approval.recordRejection(doc, APPROVAL_DOC.PR, actor, reason, { segregation: await common.getSegregationOfDuties(site) });
  doc.status = PR_STATUS.REJECTED;
  doc.updatedBy = actor.id;
  await doc.save();
  logger.info('Purchase request ditolak', { id: doc.id, by: actor.id });
  return doc;
};

/**
 * Replace the vendor quotations of an approved PR (mode WITH_QUOTATION). Clears a vendor chosen earlier.
 * @param {Array<Object>} quotations - `{ vendor, items: [{ requestItem, quantity, unitPrice }], ... }`
 * @returns {Promise<PurchaseRequest>}
 */
const setQuotations = async (requestId, quotations, site, userId) => {
  const doc = await getPurchaseRequestById(requestId, site);
  if (doc.procurementMode !== PROCUREMENT_MODE.WITH_QUOTATION) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'PR ini tanpa penawaran vendor');
  }
  common.assertStatus(
    doc,
    [PR_STATUS.APPROVED, PR_STATUS.VENDOR_SELECTED],
    'Penawaran vendor hanya bisa diisi setelah PR disetujui dan sebelum menjadi PO'
  );

  const requestItemIds = new Set(doc.items.map((i) => String(i._id)));
  const vendors = [];
  // eslint-disable-next-line no-restricted-syntax
  for (const q of quotations) {
    // eslint-disable-next-line no-await-in-loop
    await common.getSupplier(q.vendor, site);
    if (vendors.includes(String(q.vendor))) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Satu vendor hanya boleh punya satu penawaran');
    }
    vendors.push(String(q.vendor));
    q.items.forEach((item) => {
      if (!requestItemIds.has(String(item.requestItem))) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Item penawaran tidak ada di PR');
      }
    });
  }

  doc.quotations = quotations.map((q) => ({
    ...q,
    total: round(
      q.items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0),
      2
    ),
  }));
  doc.selectedQuotation = null;
  doc.status = PR_STATUS.APPROVED;
  doc.updatedBy = userId;
  return doc.save();
};

/**
 * Choose the winning quotation; the PR is VENDOR_SELECTED and can become a PO.
 * @returns {Promise<PurchaseRequest>}
 */
const selectQuotation = async (requestId, quotationId, site, userId) => {
  const doc = await getPurchaseRequestById(requestId, site);
  common.assertStatus(
    doc,
    [PR_STATUS.APPROVED, PR_STATUS.VENDOR_SELECTED],
    'Vendor hanya bisa dipilih pada PR yang sudah disetujui dan belum menjadi PO'
  );
  if (doc.procurementMode !== PROCUREMENT_MODE.WITH_QUOTATION) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'PR ini tanpa penawaran vendor');
  }
  const quotation = doc.quotations.find((q) => String(q._id) === String(quotationId));
  if (!quotation) throw new ApiError(httpStatus.NOT_FOUND, 'Penawaran tidak ditemukan');
  doc.selectedQuotation = quotation._id;
  doc.status = PR_STATUS.VENDOR_SELECTED;
  doc.updatedBy = userId;
  await doc.save();
  logger.info('Vendor purchase request dipilih', { id: doc.id, quotationId: String(quotation._id) });
  return doc;
};

/**
 * Cancel a PR that has not become a PO.
 * @returns {Promise<PurchaseRequest>}
 */
const cancelPurchaseRequest = async (requestId, reason, site, userId) => {
  const doc = await getPurchaseRequestById(requestId, site);
  common.assertStatus(doc, PR_CANCELLABLE_STATUSES, 'PR yang sudah menjadi PO atau dibatalkan tidak bisa dibatalkan');
  doc.status = PR_STATUS.CANCELLED;
  doc.approvalStage = null;
  doc.cancelReason = reason;
  doc.updatedBy = userId;
  await doc.save();
  logger.info('Purchase request dibatalkan', { id: doc.id, by: userId });
  return doc;
};

/**
 * Add uploaded files to a PR that can still change.
 * @returns {Promise<PurchaseRequest>}
 */
const addPurchaseRequestAttachments = async (requestId, files, site) => {
  const doc = await getPurchaseRequestById(requestId, site);
  common.assertStatus(doc, [...PR_EDITABLE_STATUSES, PR_STATUS.APPROVED], 'Lampiran tidak bisa ditambahkan pada status ini');
  return common.addAttachments(doc, files, site);
};

module.exports = {
  getPurchaseRequestById,
  createPurchaseRequest,
  getPurchaseRequests,
  updatePurchaseRequest,
  submitPurchaseRequest,
  approvePurchaseRequest,
  rejectPurchaseRequest,
  setQuotations,
  selectQuotation,
  cancelPurchaseRequest,
  addPurchaseRequestAttachments,
};
