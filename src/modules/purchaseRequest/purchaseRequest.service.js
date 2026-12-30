/* eslint-disable no-param-reassign, no-restricted-syntax, no-await-in-loop */
const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { periodFilter, resolvePeriod } = require('../purchase/purchase.period');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const activity = require('../purchaseActivity/purchaseActivity.service');
const { ACTIVITY_ACTION, ACTIVITY_DOC_TYPE, ACTIVITY_STAGE } = require('../purchaseActivity/purchaseActivity.constant');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { PurchaseRequest } = require('./purchaseRequest.model');
const {
  PR_STATUS,
  PR_STATUS_LABEL,
  PR_EDITABLE_STATUSES,
  PR_CANCELLABLE_STATUSES,
  PROCUREMENT_ROUTE,
  PROCUREMENT_STATUS,
  PROCUREMENT_STATUS_LABEL,
  PROCUREMENT_EDITABLE_STATUSES,
} = require('./purchaseRequest.constant');
const rules = require('./procurement.rules');
const required = require('../purchase/purchase.required');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const engine = require('../approval/approval.engine');
const verification = require('./purchaseRequest.verification');
const approvalService = require('../approval/approval.service');
const common = require('../purchase/purchase.common');
const { queryList } = require('../purchase/purchase.listQuery');
const { countStatus, countWhen, summarizePurchaseList } = require('../purchase/purchase.listSummary');
const departmentService = require('../department/department.service');
const paymentTermService = require('../paymentTerm/paymentTerm.service');
const { snapshotOf } = require('../paymentTerm/paymentTerm.schedule');
const { APPLIES_TO } = require('../paymentTerm/paymentTerm.constant');
const { receiptPolicyErrors, directTerm } = require('../purchase/purchase.receiptPolicy');
const { Product } = require('../product/product.model');
const { assertPostableAccounts } = require('../account/account.hierarchy');
const { Tax } = require('../tax/tax.model');
const { refsOf, usersOf, pick } = require('../purchase/purchase.refs');
const { buildPlan } = require('../approval/approval.engine');
const warehouseService = require('../warehouse/warehouse.service');
const { ITEM_KIND } = require('./purchaseRequest.constant');

const { PurchaseOrder } = require('../purchaseOrder/purchaseOrder.model');
const { REORDER_INACTIVE_STATUSES, PO_STATUS } = require('../purchaseOrder/purchaseOrder.constant');
const { paymentStagesForOrder, mergePaymentStages } = require('../purchase/paymentStage');

const idOf = (value) => (value && value._id ? value._id : value) || null;

const hasActiveReorders = (orders) =>
  orders.some((order) => order.reorder?.sourceOrder && !REORDER_INACTIVE_STATUSES.includes(order.status));

const requestOrderFields = (doc, orders, scheduleOrders = new Map()) => {
  const purchaseOrderRefs = (doc.purchaseOrders || [])
    .map((id) => {
      const ref = pick(orders, id);
      const order = scheduleOrders.get(String(idOf(id)));
      return ref ? { ...ref, paymentStages: paymentStagesForOrder(order) } : null;
    })
    .filter(Boolean);
  const status =
    doc.status === PR_STATUS.COMPLETED && hasActiveReorders(purchaseOrderRefs) ? PR_STATUS.IN_PROCUREMENT : doc.status;
  return {
    status,
    statusLabel: PR_STATUS_LABEL[status],
    purchaseOrderRefs,
    paymentStages: mergePaymentStages(purchaseOrderRefs.flatMap((order) => order.paymentStages || [])),
  };
};

const SORTABLE = ['transactionDate', 'createdAt', 'transactionNumber', 'requiredDate'];

const sameId = (a, b) => !!a && !!b && String(idOf(a)) === String(idOf(b));
const actorId = (actor) => actor && (actor.id || actor._id);

/** Users who see every request (not only their own): verifiers, procurement and procurement approvers. */
const seesAll = (actor) =>
  menuAccess.can(actor, [MENU.PURCHASE_FPPBJ_VERIFY, MENU.PURCHASE, MENU.PURCHASE_APPROVAL_PROC], ACCESS_METHOD.READ);

const isOwner = (doc, actor) => sameId(doc.requester, actorId(actor)) || sameId(doc.createdBy, actorId(actor));

/** Every item needs a product or a description (services have no product). */
const assertItems = (items) => {
  if (!items || items.length === 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Permintaan harus memiliki minimal satu item');
  }
  items.forEach((item, index) => {
    if (!item.product && !(item.description || '').trim()) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Item ${index + 1}: pilih produk atau isi deskripsi`);
    }
  });
};

/** A request that is only services has no goods to deliver. */
const hasGoods = (items) => (items || []).some((item) => item.kind !== ITEM_KIND.SERVICE);

/**
 * The delivery warehouse of a request: for goods the one asked for (an active warehouse of the site), else the main
 * warehouse; none for services only. `asked` is `undefined` when the caller did not send the field, so an edit keeps
 * the warehouse it had.
 */
const resolveDelivery = async (items, asked, current, site) => {
  if (!hasGoods(items)) return null;
  const wanted = asked === undefined ? idOf(current) : asked || null;
  return (await warehouseService.resolveWarehouse(site, wanted)).id;
};

const normalizeItems = (items) =>
  items.map((item) => ({
    ...item,
    product: item.product || null,
    unit: item.unit || null,
    description: item.description || '',
    specification: item.specification || '',
  }));

const getPurchaseRequestById = async (requestId, site, { session } = {}) => {
  const doc = await PurchaseRequest.findOne({ _id: requestId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Permintaan pembelian tidak ditemukan');
  return doc;
};

/** A request the actor may open: their own, or any when they see all. @throws {ApiError} 404 */
const getVisibleRequest = async (requestId, site, actor) => {
  const doc = await getPurchaseRequestById(requestId, site);
  if (!seesAll(actor) && !isOwner(doc, actor)) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Permintaan pembelian tidak ditemukan');
  }
  return doc;
};

/** The request must be the actor's own (Super Admin may act on any). @throws {ApiError} 403 */
const assertOwner = (doc, actor, message) => {
  if (actor.role === 'superadmin' || isOwner(doc, actor)) return;
  throw new ApiError(httpStatus.FORBIDDEN, message);
};

/** Rate (percent) of each tax used by the quotations, for the totals. */
const taxRatesOf = async (doc, site) => {
  const ids = [
    ...new Set(
      (doc.procurement.quotes || []).flatMap((q) =>
        q.lines
          .flatMap((l) => [l.tax, ...(l.taxes || [])].map(idOf))
          .filter(Boolean)
          .map(String)
      )
    ),
  ];
  const taxes = ids.length ? await Tax.find({ _id: { $in: ids }, site }).setOptions({ autopopulate: false }) : [];
  const rateOf = new Map(
    taxes.map((t) => [
      String(t._id),
      {
        tax: t._id,
        account: idOf(t.purchaseAccount),
        rate: t.rate,
        dppNumerator: t.dppNumerator || 1,
        dppDenominator: t.dppDenominator || 1,
        impact: t.purchaseImpact || 'add',
      },
    ])
  );
  return (tax) => rateOf.get(String(idOf(tax))) || { rate: 0, impact: 'add' };
};

/**
 * Earlier orders of each vendor (not void): how many and the latest date, so a new vendor can be told apart.
 * @returns {Promise<Map<string, {orders: number, lastOrderDate: Date|null}>>}
 */
const vendorHistory = async (vendorIds, site) => {
  const ids = [...new Set(vendorIds.filter(Boolean))].map((id) => new mongoose.Types.ObjectId(id));
  if (ids.length === 0) return new Map();
  const rows = await mongoose.models.PurchaseOrder.aggregate([
    {
      $match: {
        site: new mongoose.Types.ObjectId(String(site)),
        deleted: false,
        vendor: { $in: ids },
        status: { $ne: 'VOID' },
      },
    },
    { $group: { _id: '$vendor', orders: { $sum: 1 }, lastOrderDate: { $max: '$transactionDate' } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), { orders: r.orders, lastOrderDate: r.lastOrderDate }]));
};

/**
 * The approval levels the procurement would get for this amount: the plan while it waits, else the rule's levels.
 * Empty when the rule has no approvers yet.
 */
const approvalPreview = async (doc, amount, site) => {
  const plan =
    doc.approvalPlan && doc.approvalPlan.length && doc.procurement.status !== PROCUREMENT_STATUS.DRAFT
      ? doc.approvalPlan
      : await approvalService.getPlanFor(site, 'PURCHASE_PROCUREMENT', amount).catch(() => buildPlan([], amount));
  return plan.map((level) => ({ name: level.name, mode: level.mode, roles: level.roles.map((r) => r.name) }));
};

/**
 * The procurement as the frontend compares it: totals and score of each quotation, the cheapest one, how many
 * quotations the bidding needs and what still blocks submitting it.
 */
const procurementView = async (doc, site, users = new Map(), options = {}) => {
  const proc = doc.procurement || {};
  const precision = options.precision ?? (await common.getPrecision(site));
  const rateOf = await taxRatesOf(doc, site);
  const quotes = (proc.quotes || []).map((q) => {
    const totals = rules.quoteTotals(doc.items, q, rateOf, precision);
    return {
      id: String(q._id),
      vendor: String(idOf(q.vendor)),
      ...totals,
      termSchedule: rules.quoteTermSchedule(q, totals, precision),
      score: rules.scoreOf(q.scores),
      // won a rejected submission: cannot be chosen as the winner again
      rejected: rules.isRejectedVendor(proc, q.vendor),
    };
  });
  const complete = quotes.filter((q) => q.complete && !q.rejected);
  const cheapest = complete.length ? complete.reduce((a, b) => (b.total < a.total ? b : a)) : null;
  // the best scored quotation (label "TERTINGGI" in the comparison); null until a quotation is scored
  const scored = quotes.filter((q) => !q.rejected && q.score !== null && q.score !== undefined);
  const best = scored.length ? scored.reduce((a, b) => (b.score > a.score ? b : a)) : null;
  const estimated = rules.estimatedValue(doc.items, proc, rateOf, precision);
  const history = await vendorHistory(
    quotes.map((q) => q.vendor),
    site
  );
  return {
    statusLabel: PROCUREMENT_STATUS_LABEL[proc.status] || '',
    // the bidding is numbered after its request (FPPBJ/2026/11/0001 -> BID/2026/11/0001)
    biddingNumber: doc.transactionNumber.replace(/^[^/-]+/, 'BID'),
    quotes: quotes.map((q) => ({ ...q, vendorHistory: history.get(q.vendor) || { orders: 0, lastOrderDate: null } })),
    rejectedWinners: (proc.rejectedWinners || []).map((r) => ({
      vendor: String(idOf(r.vendor)),
      route: r.route,
      amount: r.amount,
      reason: r.reason,
      rejectedAt: r.rejectedAt,
      rejectedBy: r.rejectedBy ? String(idOf(r.rejectedBy)) : null,
      // `{ id, name, email, title }` of who rejected it, for "Ditolak oleh ..."
      rejectedByInfo: pick(users, r.rejectedBy),
    })),
    rejectionHistory: (proc.rejectionHistory || []).map((rejection) => ({
      rejectKind: rejection.rejectKind,
      reason: rejection.reason,
      rejectedAt: rejection.rejectedAt,
      rejectedBy: String(idOf(rejection.rejectedBy)),
      rejectedByInfo: pick(users, rejection.rejectedBy),
      winner: String(idOf(rejection.winner)),
      amount: rejection.amount,
      snapshot: rejection.snapshot,
      legacy: !!rejection.legacy,
    })),
    revisionCount: proc.revisionCount || 0,
    cheapestVendor: cheapest ? cheapest.vendor : null,
    highestScoreVendor: best ? best.vendor : null,
    estimatedValue: estimated,
    minQuotes: proc.route === PROCUREMENT_ROUTE.BIDDING ? rules.minQuotesFor(estimated) : 1,
    submitErrors: proc.route ? rules.submitErrors(doc.items, proc, rateOf, precision) : [],
    scoreCriteria: rules.SCORE_CRITERIA,
    // who will approve, for the amount as it stands now (before it is submitted)
    approvalPreview: await approvalPreview(doc, estimated, site),
    precision,
  };
};

/** A request as the frontend needs it: labels, the approval of the procurement and the comparison. */
const toView = async (doc, actor, site, options = {}) => {
  const segregation = await common.getSegregationOfDuties(site);
  const [users, orders, warehouses, scheduleOrders] = await Promise.all([
    usersOf([
      doc.requester,
      doc.createdBy,
      doc.verifiedBy,
      doc.returnedBy,
      doc.rejectedBy,
      ...((doc.procurement && doc.procurement.rejectedWinners) || []).map((r) => r.rejectedBy),
      ...((doc.procurement && doc.procurement.rejectionHistory) || []).map((r) => r.rejectedBy),
    ]),
    refsOf('PurchaseOrder', doc.purchaseOrders || [], site),
    refsOf('Warehouse', [doc.deliveryWarehouse], site),
    PurchaseOrder.find({ _id: { $in: (doc.purchaseOrders || []).map(idOf).filter(Boolean) }, site })
      .setOptions({ autopopulate: false })
      .select('transactionNumber termSnapshot.periodUnit items._id items.schedule')
      .lean(),
  ]);
  const scheduleOrdersById = new Map(scheduleOrders.map((order) => [String(order._id), order]));
  return {
    ...(await common.withApprovalView(doc, actor, site)),
    requestApprovalView: engine.approvalView(doc.requestApproval, actor, { segregation }),
    ...requestOrderFields(doc, orders, scheduleOrdersById),
    deliveryWarehouseId: doc.deliveryWarehouse ? String(idOf(doc.deliveryWarehouse)) : null,
    deliveryWarehouse: pick(warehouses, doc.deliveryWarehouse),
    isOwner: isOwner(doc, actor),
    requesterInfo: pick(users, doc.requester || doc.createdBy),
    verifiedByInfo: pick(users, doc.verifiedBy),
    returnedByInfo: pick(users, doc.returnedBy),
    // who rejected the procurement (approval), while it stays rejected
    rejectedByInfo: pick(users, doc.rejectedBy),
    // approved and waiting for accounting to make its order
    readyForOrder: doc.status === PR_STATUS.IN_PROCUREMENT && doc.procurement.status === PROCUREMENT_STATUS.APPROVED,
    procurementView: await procurementView(doc, site, users, options),
  };
};

/**
 * Create a request (DRAFT). The requester is the maker unless another user is given.
 * @returns {Promise<PurchaseRequest>}
 */
const createPurchaseRequest = async (data, site, actor, { session: externalSession } = {}) => {
  assertItems(data.items);
  await common.assertItemReferences(data.items, site);
  if (data.department) await departmentService.assertUsable(data.department, site);
  const { deliveryWarehouseId, ...fields } = data;
  const deliveryWarehouse = await resolveDelivery(data.items, deliveryWarehouseId, null, site);

  const session = externalSession || (await mongoose.startSession());
  if (!externalSession) session.startTransaction();
  try {
    const transactionNumber = await generatePurchaseNumber(site, 'purchaseRequest', { session });
    const [doc] = await PurchaseRequest.create(
      [
        {
          ...fields,
          deliveryWarehouse,
          items: normalizeItems(data.items),
          site,
          transactionNumber,
          requester: data.requester || actorId(actor),
          status: PR_STATUS.DRAFT,
          createdBy: actorId(actor),
          updatedBy: actorId(actor),
        },
      ],
      { session }
    );
    await activity.record(
      { site, documentType: ACTIVITY_DOC_TYPE.PURCHASE_REQUEST, document: doc, action: ACTIVITY_ACTION.CREATE, actor },
      { session }
    );
    if (!externalSession) await session.commitTransaction();
    if (!externalSession) logger.info('Permintaan pembelian dibuat', { id: doc.id, transactionNumber });
    return doc;
  } catch (error) {
    if (!externalSession) await session.abortTransaction();
    throw error;
  } finally {
    if (!externalSession) await session.endSession();
  }
};

/** List requests: everyone's for verifiers and procurement, else only the actor's own. */
const getPurchaseRequests = async (site, query, actor, options = {}) => {
  const scope = { site };
  if (!seesAll(actor) || query.mine) {
    scope.$or = [{ requester: actorId(actor) }, { createdBy: actorId(actor) }];
  }
  if (query.route) scope['procurement.route'] = query.route;
  if (query.department) scope.department = query.department;
  Object.assign(scope, periodFilter(query));
  const filter = { ...scope };
  if (query.search) {
    // number, purpose or an item description
    const text = { $regex: String(query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const search = [{ transactionNumber: text }, { purpose: text }, { 'items.description': text }];
    filter.$and = [...(filter.$and || []), { $or: search }];
  }
  const activeRequestIds = await PurchaseOrder.distinct('purchaseRequest', {
    site,
    deleted: false,
    'reorder.sourceOrder': { $exists: true },
    status: { $nin: REORDER_INACTIVE_STATUSES },
  });
  if (query.status && !query.readyForOrder) {
    const requested = [].concat(query.status);
    const currentStatuses = requested.filter((status) => status !== PR_STATUS.COMPLETED);
    const conditions = [{ status: { $in: currentStatuses } }];
    if (requested.includes(PR_STATUS.COMPLETED)) {
      conditions.push({ status: PR_STATUS.COMPLETED, _id: { $nin: activeRequestIds } });
    }
    if (requested.includes(PR_STATUS.IN_PROCUREMENT)) {
      conditions.push({ status: PR_STATUS.COMPLETED, _id: { $in: activeRequestIds } });
    }
    filter.$and = [...(filter.$and || []), { $or: conditions }];
  }
  if (query.procurementStatus) filter['procurement.status'] = query.procurementStatus;
  if (query.readyForOrder) {
    filter.status = PR_STATUS.IN_PROCUREMENT;
    filter['procurement.status'] = PROCUREMENT_STATUS.APPROVED;
  }
  if (query.hasPO !== undefined) filter['purchaseOrders.0'] = { $exists: query.hasPO };
  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const sortBy = `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`;
  const metrics = {
    waitingVerification: countStatus(PR_STATUS.SUBMITTED),
    waitingProcurement: countStatus(PR_STATUS.VERIFIED),
    inProcurement: countWhen({
      $or: [
        { $eq: ['$status', PR_STATUS.IN_PROCUREMENT] },
        { $and: [{ $eq: ['$status', PR_STATUS.COMPLETED] }, { $in: ['$_id', activeRequestIds] }] },
      ],
    }),
  };
  const [result, summary] = await Promise.all([
    queryList(
      PurchaseRequest,
      filter,
      {
        sortBy,
        page: query.page,
        limit: query.limit,
        // vendor, department, products and units as objects, like the detail
        autopopulate: true,
      },
      options.all
    ),
    summarizePurchaseList(PurchaseRequest, filter, metrics),
  ]);
  const [users, orders, warehouses, scheduleOrders] = await Promise.all([
    usersOf(result.results.flatMap((d) => [d.requester, d.createdBy])),
    refsOf(
      'PurchaseOrder',
      result.results.flatMap((d) => d.purchaseOrders || []),
      site
    ),
    refsOf(
      'Warehouse',
      result.results.map((d) => d.deliveryWarehouse),
      site
    ),
    PurchaseOrder.find({
      _id: { $in: result.results.flatMap((doc) => (doc.purchaseOrders || []).map(idOf)).filter(Boolean) },
      site,
    })
      .setOptions({ autopopulate: false })
      .select('transactionNumber termSnapshot.periodUnit items._id items.schedule')
      .lean(),
  ]);
  const scheduleOrdersById = new Map(scheduleOrders.map((order) => [String(order._id), order]));
  result.results = result.results.map((doc) => ({
    ...doc.toJSON(),
    ...requestOrderFields(doc, orders, scheduleOrdersById),
    deliveryWarehouseId: doc.deliveryWarehouse ? String(idOf(doc.deliveryWarehouse)) : null,
    deliveryWarehouse: pick(warehouses, doc.deliveryWarehouse),
    requesterInfo: pick(users, doc.requester || doc.createdBy),
    readyForOrder: doc.status === PR_STATUS.IN_PROCUREMENT && doc.procurement.status === PROCUREMENT_STATUS.APPROVED,
  }));
  return { ...result, summary, period: resolvePeriod(query) };
};

/** The requester changes a request that is a draft or was returned. */
const updatePurchaseRequest = async (requestId, data, site, actor) => {
  const doc = await getPurchaseRequestById(requestId, site);
  assertOwner(doc, actor, 'Hanya pemohon yang bisa mengubah permintaannya');
  common.assertStatus(doc, PR_EDITABLE_STATUSES, 'Hanya permintaan draf atau dikembalikan yang bisa diubah');
  if (data.items) {
    assertItems(data.items);
    await common.assertItemReferences(data.items, site);
  }
  if (data.department) await departmentService.assertUsable(data.department, site);
  const { items, iom, deliveryWarehouseId, ...rest } = data;
  Object.assign(doc, rest);
  doc.deliveryWarehouse = await resolveDelivery(items || doc.items, deliveryWarehouseId, doc.deliveryWarehouse, site);
  if (iom) Object.assign(doc.iom, iom);
  if (items) doc.items = normalizeItems(items);
  doc.updatedBy = actorId(actor);
  return doc.save();
};

/** The requester sends a draft or returned request to accounting. */
const submitPurchaseRequest = async (requestId, site, actor) => {
  const doc = await getPurchaseRequestById(requestId, site);
  assertOwner(doc, actor, 'Hanya pemohon yang bisa mengajukan permintaannya');
  common.assertStatus(doc, PR_EDITABLE_STATUSES, 'Hanya permintaan draf atau dikembalikan yang bisa diajukan');
  assertItems(doc.items);
  if (!(doc.purpose || '').trim()) throw new ApiError(httpStatus.BAD_REQUEST, 'Isi keperluan sebelum mengajukan');
  common.assertComplete(required.requestSubmitErrors(doc), 'Lengkapi permintaan sebelum diajukan');
  // a request saved before delivery locations existed gets the main warehouse here
  doc.deliveryWarehouse = await resolveDelivery(doc.items, undefined, doc.deliveryWarehouse, site);
  verification.startVerification(doc, await approvalService.getPlanFor(site, 'PURCHASE_REQUEST_VERIFY'));
  doc.status = PR_STATUS.SUBMITTED;
  doc.submittedOn = new Date();
  doc.updatedBy = actorId(actor);
  await doc.save();
  await activity.record({
    site,
    documentType: ACTIVITY_DOC_TYPE.PURCHASE_REQUEST,
    document: doc,
    action: ACTIVITY_ACTION.SUBMIT,
    actor,
  });
  logger.info('Permintaan pembelian diajukan', { id: doc.id, transactionNumber: doc.transactionNumber });
  return doc;
};

/** Approve one verification level; the last level releases the request to procurement. */
const verifyPurchaseRequest = async (requestId, note, site, actor) => {
  const segregation = await common.getSegregationOfDuties(site);
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchaseRequestById(requestId, site, { session });
    common.assertStatus(doc, [PR_STATUS.SUBMITTED], 'Hanya permintaan yang diajukan yang bisa diverifikasi');
    if (!doc.requestApproval.approvalPlan.length) {
      verification.startVerification(doc, await approvalService.getPlanFor(site, 'PURCHASE_REQUEST_VERIFY'));
    }
    const isLast = verification.approveVerification(doc, actor, note, { segregation });
    doc.updatedBy = actorId(actor);
    await doc.save({ session });
    await activity.recordApproval(
      {
        site,
        documentType: ACTIVITY_DOC_TYPE.PURCHASE_REQUEST,
        document: doc,
        approval: doc.requestApproval,
        action: isLast ? ACTIVITY_ACTION.VERIFY : ACTIVITY_ACTION.APPROVE,
        actor,
        note,
      },
      { session }
    );
    await session.commitTransaction();
    logger.info('Tingkat verifikasi permintaan pembelian disetujui', { id: doc.id, by: actorId(actor), final: isLast });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** Accounting sends the request back to the requester with what to fix. */
const returnPurchaseRequest = async (requestId, note, site, actor) => {
  const segregation = await common.getSegregationOfDuties(site);
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchaseRequestById(requestId, site, { session });
    common.assertStatus(
      doc,
      // as in the prototype: once verified the request goes on to procurement, it is no longer sent back
      [PR_STATUS.SUBMITTED],
      'Hanya permintaan yang diajukan (belum diverifikasi) yang bisa dikembalikan'
    );
    if (!doc.requestApproval.approvalPlan.length) {
      verification.startVerification(doc, await approvalService.getPlanFor(site, 'PURCHASE_REQUEST_VERIFY'));
    }
    const rejectionMeta = activity.rejectionMeta(doc.requestApproval, actor);
    verification.rejectVerification(doc, actor, note, { segregation });
    doc.updatedBy = actorId(actor);
    await doc.save({ session });
    await activity.record(
      {
        site,
        documentType: ACTIVITY_DOC_TYPE.PURCHASE_REQUEST,
        document: doc,
        action: ACTIVITY_ACTION.RETURN,
        actor,
        note,
        ...rejectionMeta,
      },
      { session }
    );
    await session.commitTransaction();
    logger.info('Permintaan pembelian dikembalikan', { id: doc.id, by: actorId(actor) });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Cancel a request that has no orders yet: the requester their own, a verifier (delete on the verify menu) any.
 */
const cancelPurchaseRequest = async (requestId, reason, site, actor) => {
  const doc = await getPurchaseRequestById(requestId, site);
  if (!menuAccess.can(actor, MENU.PURCHASE_FPPBJ_VERIFY, ACCESS_METHOD.DELETE)) {
    assertOwner(doc, actor, 'Hanya pemohon atau verifikator yang bisa membatalkan permintaan ini');
  }
  common.assertStatus(
    doc,
    PR_CANCELLABLE_STATUSES,
    'Permintaan yang sudah menjadi PO atau dibatalkan tidak bisa dibatalkan'
  );
  doc.status = PR_STATUS.CANCELLED;
  doc.requestApproval.approvalStage = null;
  doc.approvalStage = null;
  doc.cancelReason = reason;
  doc.updatedBy = actorId(actor);
  await doc.save();
  await activity.record({
    site,
    documentType: ACTIVITY_DOC_TYPE.PURCHASE_REQUEST,
    document: doc,
    action: ACTIVITY_ACTION.CANCEL,
    actor,
    note: reason,
  });
  logger.info('Permintaan pembelian dibatalkan', { id: doc.id, by: actorId(actor) });
  return doc;
};

/** Validated quotations of the body: suppliers, request items, taxes and the payment term snapshot. */
const buildQuotes = async (doc, quotes, site) => {
  const itemIds = new Set(doc.items.map((i) => String(i._id)));
  // Prototype/product rule: a mixed goods + services FPPBJ follows goods terms.
  const isService = rules.isServiceOrder(doc.items);
  const existing = new Map((doc.procurement.quotes || []).map((q) => [String(q._id), q]));
  const existingByVendor = new Map((doc.procurement.quotes || []).map((q) => [String(idOf(q.vendor)), q]));
  const vendors = new Set();
  const taxIds = new Set();
  const result = [];
  const products = await Product.find({
    _id: { $in: doc.items.map((item) => idOf(item.product)).filter(Boolean) },
    site,
  }).setOptions({ autopopulate: false });
  // eslint-disable-next-line no-restricted-syntax
  for (const [index, q] of quotes.entries()) {
    const label = `Penawaran ${index + 1}`;
    // eslint-disable-next-line no-await-in-loop
    await common.getSupplier(q.vendor, site);
    if (vendors.has(String(q.vendor))) {
      throw new ApiError(httpStatus.BAD_REQUEST, `${label}: satu vendor hanya boleh punya satu penawaran`);
    }
    vendors.add(String(q.vendor));
    const lineItems = new Set();
    q.lines.forEach((line) => {
      if (!itemIds.has(String(line.requestItem))) {
        throw new ApiError(httpStatus.BAD_REQUEST, `${label}: item penawaran tidak ada di permintaan`);
      }
      if (lineItems.has(String(line.requestItem))) {
        throw new ApiError(httpStatus.BAD_REQUEST, `${label}: satu item hanya boleh punya satu harga`);
      }
      lineItems.add(String(line.requestItem));

      if (line.tax && line.taxes && line.taxes.length) {
        throw new ApiError(httpStatus.BAD_REQUEST, `${label}: gunakan taxes saja untuk beberapa pajak`);
      }
    });

    let termSnapshot = null;
    if (q.paymentTerm) {
      // eslint-disable-next-line no-await-in-loop
      const term = await paymentTermService.getPaymentTermById(q.paymentTerm, site);
      if (!term.isActive) throw new ApiError(httpStatus.BAD_REQUEST, `${label}: termin pembayaran sudah tidak aktif`);
      const wanted = isService ? APPLIES_TO.SERVICE : APPLIES_TO.GOODS;
      if (![wanted, APPLIES_TO.BOTH].includes(term.appliesTo)) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          `${label}: termin ${term.name} tidak berlaku untuk ${isService ? 'jasa' : 'barang'}`
        );
      }
      const { value, errors } = snapshotOf(term, { ...q.termOverrides, documentAppliesTo: wanted });
      if (errors.length) throw new ApiError(httpStatus.BAD_REQUEST, `${label}: ${errors.join('; ')}`);
      termSnapshot = directTerm(value, q.withReceipt);
    }

    const policyErrors = receiptPolicyErrors(doc.items, { ...q, termSnapshot }, products);
    if (policyErrors.length) throw new ApiError(httpStatus.BAD_REQUEST, `${label}: ${policyErrors.join('; ')}`);
    const kept = q.id && existing.get(String(q.id));
    const { termOverrides, id, ...fields } = q;
    const vendorChanged =
      (kept && !sameId(kept.vendor, q.vendor)) ||
      (doc.procurement.status === PROCUREMENT_STATUS.REJECTED &&
        (doc.procurement.rejectedWinners || []).length > 0 &&
        !existingByVendor.has(String(q.vendor)));
    const candidate = {
      ...(kept ? { _id: kept._id, attachments: kept.attachments.map((a) => idOf(a)) } : {}),
      ...fields,
      shippingAmount: q.shippingAmount === undefined ? q.shipping || 0 : q.shippingAmount,
      paymentTerm: q.paymentTerm || null,
      termSnapshot,
      lines: q.lines.map((l) => ({
        ...l,
        tax: l.tax || null,
        taxes: l.taxes || [],
        finalPrice: vendorChanged ? null : l.finalPrice ?? null,
      })),
      ...(vendorChanged ? { scores: undefined } : {}),
    };
    if (rules.isRejectedVendor(doc.procurement, q.vendor)) {
      const frozen = existingByVendor.get(String(q.vendor));
      if (!frozen || JSON.stringify(rules.quoteSnapshot(candidate)) !== JSON.stringify(rules.quoteSnapshot(frozen))) {
        throw new ApiError(httpStatus.UNPROCESSABLE_ENTITY, `${label}: penawaran vendor yang ditolak tidak boleh diubah`);
      }
    }
    result.push(candidate);
  }
  result.forEach((quote) => {
    const prior = existing.get(String(quote._id || '')) || existingByVendor.get(String(quote.vendor));
    quote.lines.forEach((line) => {
      const old = prior && rules.quoteLineOf(prior, line.requestItem);
      const idsOf = (value) => {
        let selected = value.taxes && value.taxes.length ? value.taxes : [value.tax].filter(Boolean);
        if (value.taxRules && value.taxRules.length) selected = value.taxRules.map((rule) => rule.tax);
        return selected.map((tax) => String(idOf(tax))).sort();
      };
      if (old && old.taxRules && old.taxRules.length && JSON.stringify(idsOf(old)) === JSON.stringify(idsOf(line)))
        line.taxRules = old.taxRules.map((rule) => (rule.toObject ? rule.toObject() : { ...rule }));
      else idsOf(line).forEach((tax) => taxIds.add(tax));
    });
  });
  const taxes =
    taxIds.size > 0 ? await Tax.find({ _id: { $in: [...taxIds] }, site }).setOptions({ autopopulate: false }) : [];
  if (taxes.length !== taxIds.size) throw new ApiError(httpStatus.BAD_REQUEST, 'Ada pajak yang tidak ditemukan');
  const taxOf = new Map(taxes.map((tax) => [String(tax._id), tax]));
  result.forEach((quote) =>
    quote.lines.forEach((line) => {
      const ids = line.taxes && line.taxes.length ? line.taxes : [line.tax].filter(Boolean);
      // eslint-disable-next-line no-param-reassign
      if (line.taxRules && line.taxRules.length) return;
      line.taxRules = ids.map((id) => {
        const tax = taxOf.get(String(id));
        if (tax.isActive === false)
          throw new ApiError(httpStatus.BAD_REQUEST, 'Pajak nonaktif tidak dapat dipilih pada transaksi baru');
        return {
          tax: tax._id,
          name: tax.name,
          account: idOf(tax.purchaseAccount),
          rate: tax.rate,
          dppNumerator: tax.dppNumerator || 1,
          dppDenominator: tax.dppDenominator || 1,
          impact: tax.purchaseImpact || 'add',
        };
      });
    })
  );
  await assertPostableAccounts(
    result.flatMap((quote) => quote.lines.flatMap((line) => line.taxRules.map((rule) => rule.account)))
  );
  return result;
};

/**
 * The procurement can be changed while it is a draft or rejected, or while it waits for approval and no one has
 * approved yet; a change then takes it back to draft (`rules.withdrawProcurement`).
 */
const assertProcurementEditable = (doc) => {
  if (rules.canEditProcurement(doc)) return;
  const message =
    doc.procurement.status === PROCUREMENT_STATUS.SUBMITTED
      ? 'Pengadaan sudah disetujui sebagian dan tidak bisa diubah. Minta approver menolaknya untuk merevisi'
      : 'Pengadaan sudah disetujui dan tidak bisa diubah';
  throw new ApiError(httpStatus.BAD_REQUEST, message);
};

/**
 * Accounting fills the procurement of a verified request: the route, the quotations with their scores, the
 * winner and the final prices. The first save moves the request into procurement.
 */
const updateProcurement = async (requestId, data, site, actor) => {
  const doc = await getPurchaseRequestById(requestId, site);
  common.assertStatus(
    doc,
    [PR_STATUS.VERIFIED, PR_STATUS.IN_PROCUREMENT],
    'Pengadaan hanya bisa diisi untuk permintaan yang sudah diverifikasi'
  );
  assertProcurementEditable(doc);
  rules.withdrawProcurement(doc);
  const proc = doc.procurement;
  const fromRoute = proc.route;
  ['route', 'singleReason', 'belowMinQuotesReason', 'reason', 'negotiationNote', 'revisionNote'].forEach((field) => {
    if (data[field] !== undefined) proc[field] = data[field];
  });
  if (data.quotes) proc.quotes = await buildQuotes(doc, data.quotes, site);
  proc.winner = rules.winnerAfterUpdate(proc.winner, { fromRoute, toRoute: data.route, winner: data.winner });
  // a single vendor has one quotation and it wins, unless it was rejected before
  if (
    proc.route === PROCUREMENT_ROUTE.SINGLE &&
    proc.quotes.length === 1 &&
    !rules.isRejectedVendor(proc, proc.quotes[0].vendor)
  ) {
    proc.winner = idOf(proc.quotes[0].vendor);
  }
  // a bidding is won on the quoted prices (the reason and negotiation proof explain the choice); only a single
  // vendor is negotiated to a final price, as in the prototype
  if (proc.route === PROCUREMENT_ROUTE.BIDDING) rules.clearFinalPrices(proc.quotes, proc);
  const scoreErrors = rules.biddingScoreErrors(proc);
  if (scoreErrors.length) {
    if (data.winner) {
      throw new ApiError(httpStatus.BAD_REQUEST, scoreErrors.join('. '));
    }
    proc.winner = null;
  }
  if (proc.winner && !proc.quotes.some((q) => sameId(q.vendor, proc.winner))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Vendor pemenang harus salah satu vendor yang memberi penawaran');
  }
  if (rules.isRejectedVendor(proc, proc.winner)) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Vendor ini sudah ditolak pada pengajuan sebelumnya dan tidak bisa dipilih lagi sebagai pemenang'
    );
  }

  if (doc.status === PR_STATUS.VERIFIED && proc.route) {
    doc.status = PR_STATUS.IN_PROCUREMENT;
    proc.routedAt = new Date();
    proc.routedBy = actorId(actor);
  }
  doc.markModified('procurement');
  doc.updatedBy = actorId(actor);
  await doc.save();
  return doc;
};

/** Accounting sends the procurement to approval; the amount is the total of the winning quotation. */
const submitProcurement = async (requestId, site, actor, data = {}) => {
  const doc = await getPurchaseRequestById(requestId, site);
  common.assertStatus(doc, [PR_STATUS.IN_PROCUREMENT], 'Pilih jalur pengadaan terlebih dahulu');
  if (!PROCUREMENT_EDITABLE_STATUSES.includes(doc.procurement.status)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pengadaan sudah diajukan');
  }
  const resubmitting = doc.procurement.status === PROCUREMENT_STATUS.REJECTED;
  if (data.revisionNote !== undefined) doc.procurement.revisionNote = data.revisionNote;
  const precision = await common.getPrecision(site);
  const rateOf = await taxRatesOf(doc, site);
  const errors = rules.submitErrors(doc.items, doc.procurement, rateOf, precision);
  if (errors.length)
    throw new ApiError(resubmitting ? httpStatus.UNPROCESSABLE_ENTITY : httpStatus.BAD_REQUEST, errors.join('. '));
  // every quotation must price each requested item; the offered specification is optional
  const vendorName = (vendorId) => {
    const quote = doc.procurement.quotes.find((q) => String(idOf(q.vendor)) === vendorId);
    const vendor = quote && quote.vendor;
    return vendor && typeof vendor === 'object' ? vendor.companyName || vendor.displayName || '' : '';
  };
  common.assertComplete(
    required.quoteSubmitErrors(
      doc.items,
      doc.procurement.quotes.filter((q) => !rules.isRejectedVendor(doc.procurement, q.vendor)),
      vendorName
    ),
    'Lengkapi penawaran sebelum diajukan'
  );

  const amount = rules.quoteTotals(doc.items, rules.winnerQuote(doc.procurement), rateOf, precision).total;
  engine.submitForApproval(doc, await approvalService.getPlanFor(site, 'PURCHASE_PROCUREMENT', amount));
  doc.procurement.status = PROCUREMENT_STATUS.SUBMITTED;
  doc.procurement.amount = amount;
  doc.procurement.submittedBy = actorId(actor);
  if (resubmitting) doc.procurement.revisionCount = (doc.procurement.revisionCount || 0) + 1;
  doc.markModified('procurement');
  doc.updatedBy = actorId(actor);
  await doc.save();
  await activity.record({
    site,
    documentType: ACTIVITY_DOC_TYPE.PURCHASE_REQUEST,
    document: doc,
    action: ACTIVITY_ACTION.SUBMIT,
    stage: ACTIVITY_STAGE.PROCUREMENT,
    actor,
    totalLevels: (doc.approvalPlan || []).length || null,
    note: resubmitting ? `Diajukan ulang (revisi ke-${doc.procurement.revisionCount}): ${doc.procurement.revisionNote}` : '',
  });
  logger.info('Pengadaan diajukan', { id: doc.id, amount });
  return doc;
};

/**
 * Make the draft order of an approved procurement: a PO, or an SPK when every item is a service, with the winner's
 * prices and term. The request is then completed. Runs in the caller's transaction.
 */
const makeOrdersInSession = async (doc, site, userId, session) => {
  // required here: the order service requires this module's model
  // eslint-disable-next-line global-require
  const orderService = require('../purchaseOrder/purchaseOrder.service');
  const orders = await orderService.createFromProcurement(doc, site, userId, session);
  // the caller saves the request in the same transaction
  // eslint-disable-next-line no-param-reassign
  doc.purchaseOrders = [...doc.purchaseOrders, ...orders.map((o) => o._id)];
  // eslint-disable-next-line no-param-reassign
  doc.status = PR_STATUS.COMPLETED;
  logger.info('Pesanan dibuat dari pengadaan', { id: doc.id, orders: orders.map((o) => o.transactionNumber) });
  return orders;
};

/**
 * Approve the waiting level of the procurement. The last level also makes the draft PO/SPK from the winning
 * quotation in the same transaction (as in the prototype), which completes the request; accounting then sends it to
 * the vendor from the order.
 */
const approveProcurement = async (requestId, site, actor, note) => {
  const segregation = await common.getSegregationOfDuties(site);
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchaseRequestById(requestId, site, { session });
    if (doc.procurement.status !== PROCUREMENT_STATUS.SUBMITTED) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Pengadaan tidak sedang menunggu persetujuan');
    }
    const isLast = engine.recordApproval(doc, actor, note, { segregation });
    if (isLast) {
      doc.procurement.status = PROCUREMENT_STATUS.APPROVED;
      doc.procurement.approvedAt = new Date();
      await makeOrdersInSession(doc, site, actorId(actor), session);
    }
    doc.markModified('procurement');
    doc.updatedBy = actorId(actor);
    await doc.save({ session });
    await activity.recordApproval(
      {
        site,
        documentType: ACTIVITY_DOC_TYPE.PURCHASE_REQUEST,
        document: doc,
        action: ACTIVITY_ACTION.APPROVE,
        stage: ACTIVITY_STAGE.PROCUREMENT,
        actor,
        note,
      },
      { session }
    );
    await session.commitTransaction();
    logger.info('Pengadaan disetujui', { id: doc.id, by: actorId(actor), final: isLast });
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * "Buat pesanan" for an approved procurement that has no order: the final approval normally makes it, so this is
 * the fallback the prototype shows when an approved procurement is left without an order.
 */
const createOrders = async (requestId, site, actor) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchaseRequestById(requestId, site, { session });
    if (doc.status !== PR_STATUS.IN_PROCUREMENT || doc.procurement.status !== PROCUREMENT_STATUS.APPROVED) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Pesanan hanya bisa dibuat dari pengadaan yang sudah disetujui');
    }
    await makeOrdersInSession(doc, site, actorId(actor), session);
    doc.updatedBy = actorId(actor);
    await doc.save({ session });
    await session.commitTransaction();
    return doc;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/** Reject the procurement: it goes back to accounting to be revised and sent again. */
const rejectProcurement = async (requestId, site, actor, { rejectKind, reason }) => {
  const session = await mongoose.startSession();
  try {
    let doc;
    await session.withTransaction(async () => {
      doc = await getPurchaseRequestById(requestId, site, { session });
      if (doc.procurement.status !== PROCUREMENT_STATUS.SUBMITTED) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Pengadaan tidak sedang menunggu persetujuan');
      }
      const rejectionMeta = activity.rejectionMeta(doc, actor);
      const rejectedAt = new Date();
      const rejection = {
        rejectKind,
        reason,
        rejectedAt,
        rejectedBy: actorId(actor),
        winner: doc.procurement.winner,
        amount: doc.procurement.amount,
        snapshot: rules.submissionSnapshot(doc.items, doc.procurement),
      };
      engine.recordRejection(doc, actor, reason, { segregation: await common.getSegregationOfDuties(site) });
      doc.procurement.rejectionHistory.push(rejection);
      if (rejectKind === 'VENDOR')
        rules.recordRejectedWinner(doc.procurement, { by: actorId(actor), reason, at: rejectedAt });
      doc.procurement.status = PROCUREMENT_STATUS.REJECTED;
      doc.procurement.revisionNote = '';
      doc.markModified('procurement');
      doc.updatedBy = actorId(actor);
      await doc.save({ session });
      await activity.record(
        {
          site,
          documentType: ACTIVITY_DOC_TYPE.PURCHASE_REQUEST,
          document: doc,
          action: ACTIVITY_ACTION.REJECT,
          stage: ACTIVITY_STAGE.PROCUREMENT,
          actor,
          note: `${rejectKind === 'VENDOR' ? 'Tolak vendor' : 'Minta revisi'}: ${reason}`,
          ...rejectionMeta,
        },
        { session }
      );
    });
    logger.info('Pengadaan ditolak', { id: doc.id, by: actorId(actor), rejectKind });
    return doc;
  } finally {
    await session.endSession();
  }
};

/**
 * After the only order of a request is voided, the request goes back to procurement (draft) so accounting can
 * choose again. Called by the order service inside its transaction.
 */
const reopenProcurement = async (requestId, orderId, site, userId, session) => {
  const doc = await getPurchaseRequestById(requestId, site, { session });
  doc.purchaseOrders = doc.purchaseOrders.filter((id) => !sameId(id, orderId));
  const remaining =
    doc.purchaseOrders.length &&
    (await PurchaseOrder.exists({
      _id: { $in: doc.purchaseOrders },
      site,
      deleted: false,
      status: { $nin: [PO_STATUS.VOID, PO_STATUS.REJECTED] },
    }).session(session));
  if (!remaining && doc.status === PR_STATUS.COMPLETED) {
    // back to procurement as a draft: another vendor may be chosen and approved again
    doc.status = PR_STATUS.IN_PROCUREMENT;
    doc.procurement.status = PROCUREMENT_STATUS.DRAFT;
    doc.approvalStage = null;
    doc.approvals = [];
    doc.markModified('procurement');
  }
  doc.updatedBy = userId;
  await doc.save({ session });
  return doc;
};

/**
 * Add uploaded files to the request (`target: request`), its IOM (`iom`) or a quotation (`quote`, with `quoteId`).
 */
const addAttachments = async (requestId, { target = 'request', quoteId } = {}, files, site, actor) => {
  const doc = await getPurchaseRequestById(requestId, site);
  if (target === 'negotiation') {
    assertProcurementEditable(doc);
    rules.withdrawProcurement(doc);
    if (!files || files.length === 0) throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ada file yang diunggah');
    // eslint-disable-next-line global-require
    const MediasModule = require('../medias');
    const medias = await MediasModule.service.uploadFiles(files, site);
    doc.procurement.negotiationAttachments = [
      ...(doc.procurement.negotiationAttachments || []).map((a) => idOf(a)),
      ...medias.map((m) => m._id),
    ];
    doc.markModified('procurement');
    return doc.save();
  }
  if (target === 'quote') {
    assertProcurementEditable(doc);
    rules.withdrawProcurement(doc);
    const quote = doc.procurement.quotes.find((q) => sameId(q._id, quoteId));
    if (!quote) throw new ApiError(httpStatus.NOT_FOUND, 'Penawaran tidak ditemukan');
    if (!files || files.length === 0) throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ada file yang diunggah');
    // eslint-disable-next-line global-require
    const MediasModule = require('../medias');
    const medias = await MediasModule.service.uploadFiles(files, site);
    quote.attachments = [...quote.attachments.map((a) => idOf(a)), ...medias.map((m) => m._id)];
    doc.markModified('procurement');
    return doc.save();
  }
  assertOwner(doc, actor, 'Hanya pemohon yang bisa menambah lampiran permintaan');
  common.assertStatus(doc, PR_EDITABLE_STATUSES, 'Lampiran hanya bisa ditambahkan pada permintaan draf atau dikembalikan');
  if (target === 'iom') {
    if (!files || files.length === 0) throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak ada file yang diunggah');
    // eslint-disable-next-line global-require
    const MediasModule = require('../medias');
    const medias = await MediasModule.service.uploadFiles(files, site);
    doc.iom.attachments = [...doc.iom.attachments.map((a) => idOf(a)), ...medias.map((m) => m._id)];
    return doc.save();
  }
  return common.addAttachments(doc, files, site);
};

module.exports = {
  seesAll,
  getPurchaseRequestById,
  getVisibleRequest,
  toView,
  createPurchaseRequest,
  getPurchaseRequests,
  updatePurchaseRequest,
  submitPurchaseRequest,
  verifyPurchaseRequest,
  returnPurchaseRequest,
  cancelPurchaseRequest,
  updateProcurement,
  submitProcurement,
  approveProcurement,
  createOrders,
  rejectProcurement,
  reopenProcurement,
  addAttachments,
};
