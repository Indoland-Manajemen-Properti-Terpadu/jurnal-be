const { createHash } = require('crypto');
const mongoose = require('mongoose');
const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { PurchaseOrder } = require('./purchaseOrder.model');
const { PurchaseRequest } = require('../purchaseRequest/purchaseRequest.model');
const { Contact } = require('../contact/contact.model');
const { Product } = require('../product/product.model');
const { PO_STATUS, REORDER_INACTIVE_STATUSES } = require('./purchaseOrder.constant');
const { initialOrderStatus } = require('./purchaseOrder.status');
const { reorderBlockReasonOf, reorderItemsOf, isShipping } = require('./purchaseOrder.reorderRules');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const common = require('../purchase/purchase.common');
const { advanceAmountOfPriced } = require('../paymentTerm/paymentTerm.schedule');
const approvalService = require('../approval/approval.service');
const engine = require('../approval/approval.engine');
const activity = require('../purchaseActivity/purchaseActivity.service');
const { ACTIVITY_DOC_TYPE, ACTIVITY_ACTION, ACTIVITY_STAGE } = require('../purchaseActivity/purchaseActivity.constant');
const { refsOf, pick, idOf } = require('../purchase/purchase.refs');

const APPROVAL_KEY = 'PURCHASE_REORDER';
const actorId = (actor) => actor._id || actor.id;

const sourceOrderById = async (orderId, site, session) => {
  const source = await PurchaseOrder.findOne({ _id: orderId, site })
    .setOptions({ autopopulate: false })
    .session(session || null);
  if (!source) throw new ApiError(httpStatus.NOT_FOUND, 'PO/SPK sumber tidak ditemukan');
  return source;
};

const relatedReorders = async (orderId, site) => {
  const orders = await PurchaseOrder.find({
    site,
    'reorder.sourceOrder': orderId,
    status: { $nin: [PO_STATUS.REJECTED, PO_STATUS.VOID] },
  })
    .setOptions({ autopopulate: false })
    .select('transactionNumber transactionDate status isService')
    .sort('-transactionDate -_id');
  const reorderedOrders = orders.map((order) => order.toJSON());
  return {
    reorderedOrders,
    activeReorders: reorderedOrders.filter((order) => !REORDER_INACTIVE_STATUSES.includes(order.status)),
  };
};

/** Eligibility and source items for the picker and order detail. */
const sourceView = (doc) => {
  const reorderBlockReason = reorderBlockReasonOf(doc);
  return { canReorder: !reorderBlockReason, reorderBlockReason };
};

/** List completed orders, including contracts that are shown disabled in the picker. */
const listSources = async (site, { search, page, limit }) => {
  const filter = { site, status: PO_STATUS.COMPLETED };
  if (search) {
    const refFilter = (Model, match) =>
      Model.find({ site, ...match })
        .setOptions({ autopopulate: false })
        .select('_id')
        .lean();
    const [vendors, products] = await Promise.all([
      refFilter(Contact, { $or: [common.numberSearch(search, 'companyName'), common.numberSearch(search, 'displayName')] }),
      refFilter(Product, common.numberSearch(search, 'name')),
    ]);
    filter.$or = [
      common.numberSearch(search),
      common.numberSearch(search, 'items.description'),
      { vendor: { $in: vendors.map((vendor) => vendor._id) } },
      { 'items.product': { $in: products.map((product) => product._id) } },
    ];
  }
  const result = await PurchaseOrder.paginate(filter, {
    page,
    limit,
    sortBy: 'transactionDate:desc,_id:desc',
    autopopulate: true,
  });
  return {
    ...result,
    results: result.results.map((order) => {
      const { id, transactionNumber, transactionDate, isService, vendor, items, total, status } = order.toJSON();
      return {
        id,
        transactionNumber,
        transactionDate,
        isService,
        vendor,
        total,
        status,
        ...sourceView(order),
        items: items.map((item, index) => ({ ...item, reorderSelectable: !isShipping(order.items[index]) })),
      };
    }),
  };
};

const pricedReorderOf = async (source, data, site) => {
  const reason = reorderBlockReasonOf(source);
  if (reason) throw new ApiError(httpStatus.BAD_REQUEST, reason);
  const items = reorderItemsOf(source, data.items);
  const { isPriceIncludeTax, discountType, discountValue, freightAmount, withholdingType, withholdingValue } = source;
  const priceIncreased = items.some((item) => item.unitPrice > item.previousUnitPrice);
  const priced = await common.priceDocument(
    { items, isPriceIncludeTax, discountType, discountValue, freightAmount, withholdingType, withholdingValue },
    site
  );
  return { priced, priceIncreased, totalIncreased: priced.total > source.total };
};

/** Recalculate prices and show the approval plan that applies to this total. */
const preview = async (orderId, data, site) => {
  const source = await sourceOrderById(orderId, site);
  const { priced, priceIncreased, totalIncreased } = await pricedReorderOf(source, data, site);
  const [{ activeReorders }, precision, approval] = await Promise.all([
    relatedReorders(orderId, site),
    common.getPrecision(site),
    approvalService
      .getPlanFor(site, APPROVAL_KEY, priced.total)
      .then((approvalPlan) => ({ approvalPlan, approvalConfigurationError: null }))
      .catch((error) => {
        if (!(error instanceof ApiError) || error.statusCode !== httpStatus.BAD_REQUEST) throw error;
        return { approvalPlan: [], approvalConfigurationError: error.message };
      }),
  ]);
  return {
    ...priced,
    items: priced.items.map((item) => ({ ...item, sourceItemId: item.reorderSourceItem })),
    sourceTotal: source.total,
    priceIncreased,
    totalIncreased,
    requiresReason: priceIncreased || totalIncreased,
    activeReorders,
    precision,
    ...approval,
  };
};

const submissionHashOf = ({ items, note = '' }) =>
  createHash('sha256')
    .update(
      JSON.stringify({
        items: items
          .map(({ sourceItemId, quantity, unitPrice }) => [sourceItemId.toLowerCase(), quantity, unitPrice])
          .sort(([a], [b]) => a.localeCompare(b)),
        note,
      })
    )
    .digest('hex');

const assertSameSubmission = (existing, userId, hash) => {
  if (String(existing.createdBy) !== String(userId) || existing.reorder.submissionHash !== hash) {
    throw new ApiError(httpStatus.CONFLICT, 'Kunci pengajuan sudah dipakai untuk pesan ulang yang berbeda');
  }
  return existing;
};

/** Submit a new PO/SPK and link it to its FPPBJ in the same transaction. */
const submit = async (orderId, data, site, actor) => {
  const userId = actorId(actor);
  const idempotencyKey = data.idempotencyKey.toLowerCase();
  const submissionHash = submissionHashOf(data);
  const filter = { site, 'reorder.sourceOrder': orderId, 'reorder.idempotencyKey': idempotencyKey };
  const session = await mongoose.startSession();
  try {
    const order = await session.withTransaction(async () => {
      const existing = await PurchaseOrder.findOne(filter).session(session);
      if (existing) return assertSameSubmission(existing, userId, submissionHash);

      const source = await sourceOrderById(orderId, site, session);
      const { priced, priceIncreased, totalIncreased } = await pricedReorderOf(source, data, site);
      if ((priceIncreased || totalIncreased) && !data.note) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Alasan wajib diisi jika harga satuan atau total naik', [
          { field: 'note', message: 'Isi alasan kenaikan' },
        ]);
      }
      const request = await PurchaseRequest.findOne({ _id: source.purchaseRequest, site })
        .setOptions({ autopopulate: false })
        .session(session);
      if (!request) throw new ApiError(httpStatus.BAD_REQUEST, 'Permintaan awal PO/SPK tidak ditemukan');
      await common.getSupplier(source.vendor, site);
      await common.assertItemReferences(priced.items, site);
      const precision = await common.getPrecision(site);
      const plan = await approvalService.getPlanFor(site, APPROVAL_KEY, priced.total);
      const transactionDate = new Date();
      const expectedDate = source.expectedDate
        ? new Date(transactionDate.getTime() + Math.max(0, source.expectedDate - source.transactionDate))
        : undefined;
      const transactionNumber = await generatePurchaseNumber(site, source.isService ? 'workOrder' : 'purchaseOrder', {
        session,
      });
      const doc = new PurchaseOrder({
        ...priced,
        site,
        transactionNumber,
        transactionDate,
        expectedDate,
        vendor: source.vendor,
        purchaseRequest: source.purchaseRequest,
        isService: source.isService,
        withReceipt: source.withReceipt,
        freightSeparate: source.freightSeparate,
        shippingMode: source.shippingMode,
        shippingStops: source.shippingStops,
        paymentTerm: source.paymentTerm,
        termSnapshot: source.termSnapshot,
        warehouse: source.warehouse,
        deliveryAddress: source.deliveryAddress,
        warranty: source.warranty,
        isPriceIncludeTax: source.isPriceIncludeTax,
        discountType: source.discountType,
        discountValue: source.discountValue,
        withholdingType: source.withholdingType,
        withholdingValue: source.withholdingValue,
        withholdingAccount: source.withholdingAccount,
        withholdingTaxCode: source.withholdingTaxCode,
        advanceAmount: advanceAmountOfPriced(priced, source.termSnapshot, precision),
        status: PO_STATUS.PENDING_APPROVAL,
        memo: source.memo,
        reorder: {
          sourceOrder: source._id,
          note: data.note,
          sourceTotal: source.total,
          priceIncreased,
          totalIncreased,
          idempotencyKey,
          submissionHash,
        },
        createdBy: userId,
        updatedBy: userId,
      });
      engine.submitForApproval(doc, plan);
      await doc.save({ session });
      request.purchaseOrders.push(doc._id);
      await request.save({ session });
      await activity.record(
        {
          site,
          documentType: ACTIVITY_DOC_TYPE.PURCHASE_ORDER,
          document: doc,
          action: ACTIVITY_ACTION.SUBMIT,
          stage: ACTIVITY_STAGE.REORDER,
          actor,
          note: data.note,
          totalLevels: plan.length,
        },
        { session }
      );
      return doc;
    });
    logger.info('Pesan ulang PO/SPK diajukan', { id: order.id, by: userId });
    return order;
  } catch (error) {
    if (error.code === 11000) {
      const existing = await PurchaseOrder.findOne(filter);
      if (existing) return assertSameSubmission(existing, userId, submissionHash);
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

/** Apply one decision to the recorded approval level and activate only on final approval. */
const decide = async (orderId, data, site, actor, reject = false) => {
  const segregation = await common.getSegregationOfDuties(site);
  const session = await mongoose.startSession();
  try {
    const order = await session.withTransaction(async () => {
      const doc = await sourceOrderById(orderId, site, session);
      if (!doc.reorder || doc.status !== PO_STATUS.PENDING_APPROVAL || doc.approvalStage !== data.approvalStage) {
        throw new ApiError(httpStatus.CONFLICT, 'Tahap persetujuan sudah berubah. Muat ulang detail PO/SPK.');
      }
      const level = doc.approvalStage;
      const entry = {
        site,
        documentType: ACTIVITY_DOC_TYPE.PURCHASE_ORDER,
        document: doc,
        stage: ACTIVITY_STAGE.REORDER,
        actor,
        level,
      };
      if (reject) {
        const meta = activity.rejectionMeta(doc, actor);
        engine.recordRejection(doc, actor, data.reason, { segregation });
        doc.status = PO_STATUS.REJECTED;
        await activity.record({ ...entry, ...meta, action: ACTIVITY_ACTION.REJECT, note: data.reason }, { session });
      } else {
        if (engine.recordApproval(doc, actor, data.note, { segregation })) doc.status = initialOrderStatus(doc);
        await activity.recordApproval({ ...entry, action: ACTIVITY_ACTION.APPROVE, note: data.note }, { session });
      }
      doc.updatedBy = actorId(actor);
      await doc.save({ session });
      return doc;
    });
    logger.info('Keputusan pesan ulang PO/SPK dicatat', { id: order.id, by: actorId(actor), status: order.status });
    return order;
  } finally {
    await session.endSession();
  }
};

/** Resolve source links in one query for the order list. */
const sourceRefs = (orders, site) =>
  refsOf(
    'PurchaseOrder',
    orders.map((order) => order.reorder?.sourceOrder),
    site
  );
const sourceRefOf = (order, refs) => pick(refs, idOf(order.reorder?.sourceOrder));

module.exports = { listSources, preview, submit, decide, sourceView, relatedReorders, sourceRefs, sourceRefOf, isShipping };
