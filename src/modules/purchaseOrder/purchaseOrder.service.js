/* eslint-disable no-param-reassign, no-restricted-syntax, no-await-in-loop */
const httpStatus = require('http-status');
const mongoose = require('mongoose');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { PurchaseOrder } = require('./purchaseOrder.model');
const {
  PO_STATUS,
  orderStatusLabelOf,
  PO_EDITABLE_STATUSES,
  PO_CLOSABLE_STATUSES,
  PO_VOIDABLE_STATUSES,
  PO_SENDABLE_STATUSES,
  PO_OPEN_STATUSES,
  REORDER_INVALID_STATUSES,
} = require('./purchaseOrder.constant');
const { deriveOrderStatus, initialOrderStatus, isBillOnly, spkItemStatusOf } = require('./purchaseOrder.status');
const { advanceStateOf } = require('./purchaseOrder.advance');
const { generatePurchaseNumber } = require('../purchase/purchaseNumber');
const common = require('../purchase/purchase.common');
const { queryList } = require('../purchase/purchase.listQuery');
const { countStatus, summarizePurchaseList } = require('../purchase/purchase.listSummary');
const rules = require('../purchaseRequest/procurement.rules');
const { SCHEDULE_KIND, expandOrderLine, advanceAmountOfPriced } = require('../paymentTerm/paymentTerm.schedule');
const { Warehouse } = require('../warehouse/warehouse.model');
const config = require('../../config/config');
const settingService = require('../setting/setting.service');
const { printPurchaseOrder } = require('../purchase/purchase.print');
const { describeEmailError } = require('../sale/sale.email');
const { emailFailureStatus } = require('../saleQuote/saleQuote.email');
const { resolveOrderRecipients, invalidEmails, buildOrderEmail } = require('./purchaseOrder.email');
const { refsOf, pick } = require('../purchase/purchase.refs');
const { Product } = require('../product/product.model');
const { receiptPolicyErrors, directTerm, priceChangePolicyError } = require('../purchase/purchase.receiptPolicy');
const { quotationFreight, freightShares } = require('../purchase/purchase.freight');
const { round } = require('../../utils/math');
const { balanceOf } = require('../purchase/purchase.retention');
const { GR_KIND } = require('../goodsReceipt/goodsReceipt.constant');

const reorder = require('./purchaseOrder.reorder');
const priceChange = require('./purchaseOrder.priceChange');
const { advanceOnlyPriceChangeEligible } = require('./purchaseOrder.priceChangeEligibility');
const { approvalView } = require('../approval/approval.engine');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const activity = require('../purchaseActivity/purchaseActivity.service');
const { ACTIVITY_DOC_TYPE } = require('../purchaseActivity/purchaseActivity.constant');
const { paymentStagesForOrder } = require('../purchase/paymentStage');
const { commercialItemsOf } = require('./purchaseOrder.cbdPresentation');

const SORTABLE = ['transactionDate', 'createdAt', 'transactionNumber', 'finalAmount', 'expectedDate'];

const idOf = (value) => (value && value._id ? value._id : value) || null;
const addDays = (date, days) => new Date(new Date(date).getTime() + (days || 0) * 86400000);

const getPurchaseOrderById = async (orderId, site, { session } = {}) => {
  const doc = await PurchaseOrder.findOne({ _id: orderId, site }).session(session || null);
  if (!doc) throw new ApiError(httpStatus.NOT_FOUND, 'Purchase order tidak ditemukan');
  return doc;
};

/**
 * The bills, payment requests and vouchers that decide the down payment of orders (see `purchaseOrder.advance.js`).
 * @returns {Promise<{bills: Array, requests: Array, vouchers: Array}>}
 */
const advanceDocsOf = async (orderIds, site, session) => {
  // eslint-disable-next-line global-require
  const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
  // eslint-disable-next-line global-require
  const { PurchasePaymentRequest } = require('../purchasePayment/paymentRequest.model');
  // eslint-disable-next-line global-require
  const { PurchasePayment } = require('../purchasePayment/purchasePayment.model');
  const bills = await PurchaseBill.find({ site, 'items.purchaseOrder': { $in: orderIds }, status: { $ne: 'VOID' } })
    .setOptions({ autopopulate: false })
    .select('transactionNumber status items total remainingAmount')
    .session(session || null)
    .lean();
  const requests = await PurchasePaymentRequest.find({
    site,
    $or: [{ purchaseOrder: { $in: orderIds } }, { 'items.bill': { $in: bills.map((b) => b._id) } }],
  })
    .setOptions({ autopopulate: false })
    .select('transactionNumber kind status amount purchaseOrder items paymentVoucher advanceAppliedAmount')
    .session(session || null)
    .lean();
  const voucherIds = requests.map((r) => r.paymentVoucher).filter(Boolean);
  const vouchers = voucherIds.length
    ? await PurchasePayment.find({ site, _id: { $in: voucherIds } })
        .setOptions({ autopopulate: false })
        .select('transactionNumber status paidAt')
        .session(session || null)
        .lean()
    : [];
  return { bills, requests, vouchers };
};

/**
 * The down payment state of one order: whether a FPB/BAPP may be recorded, and its faktur DP, payment requests and
 * vouchers. `null` when the order has no DP.
 */
const advanceStateFor = async (order, site, session) => {
  const precision = await common.getPrecision(site);
  return advanceStateOf(order, await advanceDocsOf([order._id], site, session), precision);
};

/**
 * Nothing is received on an order with a down payment before the DP is paid.
 * @throws {ApiError} 400 with what is still to do for the DP
 */
const assertAdvancePaid = async (order, site, session) => {
  const state = await advanceStateFor(order, site, session);
  if (state && !state.receiptAllowed) throw new ApiError(httpStatus.BAD_REQUEST, state.receiptBlockReason);
};

/**
 * What the order lists and screens show besides the order itself, for several orders at once:
 *   - `purchaseRequestRef`: its request (number, purpose);
 *   - `billedAmount` / `payableAmount`: what its bills hold (with tax) and what is still owed to the vendor for it
 *     ("Hutang ke vendor"; a bill of several orders is shared by what each order holds of it);
 *   - `advance`: the down payment of its term and how much is requested, paid, used by bills and still to request;
 *   - `retention`: what is held back from the termin, the maintenance period and the release day (`null` without retention);
 *   - `advanceState`: the faktur DP, payment requests and vouchers of the DP and whether a FPB/BAPP may be recorded
 *     (`null` without DP, see `purchaseOrder.advance.js`).
 */
/**
 * The retention of an order for its detail screen (information only, nothing to press): what is held, the maintenance
 * period and the day it may be released. `null` for an order without retention.
 */
const retentionViewOf = (order, state) => {
  if (!order.retention || !(order.retention.totalAmount > 0) || !state) return null;
  const release = state.releaseBill;
  return {
    percent: order.retention.percent || 0,
    maintenanceMonths: order.retention.maintenanceMonths || 0,
    maintenanceDuration:
      order.retention.maintenanceDuration == null
        ? order.retention.maintenanceMonths || 0
        : order.retention.maintenanceDuration,
    maintenanceUnit: order.retention.maintenanceUnit || 'month',
    totalAmount: order.retention.totalAmount,
    heldAmount: order.retention.heldAmount || 0,
    releasedAmount: order.retention.releasedAmount || 0,
    balance: state.balance,
    state: state.state,
    stateLabel: state.label,
    maintenanceFrom: order.retention.maintenanceFrom || null,
    releasableFrom: state.releasableFrom,
    reminderDate: state.reminderDate,
    daysLeft: state.daysLeft,
    releaseBill: release
      ? { id: release.id, transactionNumber: release.transactionNumber, status: release.status, total: release.total }
      : null,
  };
};

const serviceItemReceiptsOf = async (orders, site) => {
  const spkIds = orders.filter((o) => o.isService).map((o) => o._id);
  if (spkIds.length === 0) return new Map();
  // eslint-disable-next-line global-require
  const { GoodsReceipt } = require('../goodsReceipt/goodsReceipt.model');
  const receipts = await GoodsReceipt.find({
    site,
    purchaseOrder: { $in: spkIds },
    kind: GR_KIND.SERVICE,
  })
    .setOptions({ autopopulate: false })
    .select('status items.purchaseOrderItem submittedAt createdAt')
    .sort({ createdAt: -1, _id: -1 })
    .lean();
  const byItem = new Map();
  receipts.forEach((receipt) => {
    // A resubmission can be newer than another BAPP even when its document was created first.
    const submittedAt = receipt.submittedAt || receipt.createdAt || 0;
    (receipt.items || []).forEach((line) => {
      const key = String(line.purchaseOrderItem);
      const latest = byItem.get(key);
      if (!latest || submittedAt > latest.submittedAt) {
        byItem.set(key, { submittedAt, status: receipt.status });
      }
    });
  });
  return byItem;
};

const summariesOf = async (orders, site, options = {}) => {
  const ids = orders.map((o) => o._id);
  const precision = options.precision ?? (await common.getPrecision(site));
  const [requests, related, itemReceipts] = await Promise.all([
    refsOf(
      'PurchaseRequest',
      orders.map((o) => o.purchaseRequest),
      site
    ),
    advanceDocsOf(ids, site),
    serviceItemReceiptsOf(orders, site),
  ]);
  const { bills } = related;
  // eslint-disable-next-line global-require
  const retentionStates = await require('../purchaseBill/purchaseBill.release').retentionStatesOf(orders, site);
  const advances = related.requests.filter((r) => r.kind === 'DP' && !['CANCELLED', 'REJECTED'].includes(r.status));
  const result = new Map();
  orders.forEach((order) => {
    const key = String(order._id);
    let billed = 0;
    let payable = 0;
    bills.forEach((bill) => {
      const lines = bill.items.filter((l) => String(l.purchaseOrder) === key);
      if (lines.length === 0) return;
      const gross = lines.reduce((sum, l) => sum + l.amount - (l.discountAmount || 0) + (l.taxAmount || 0), 0);
      billed += gross;
      if (bill.status !== 'DRAFT' && bill.total > 0) payable += (bill.remainingAmount * gross) / bill.total;
    });
    const own = advances.filter((a) => String(a.purchaseOrder) === key);
    const requested = own.reduce((sum, a) => sum + a.amount, 0);
    const paid = own.filter((a) => a.status === 'PAID').reduce((sum, a) => sum + a.amount, 0);
    const used = own.reduce((sum, a) => sum + (a.advanceAppliedAmount || 0), 0);
    const plainItems = order.isService
      ? (order.items || []).map((item) => {
          const obj = item.toJSON ? item.toJSON() : { ...item };
          if (REORDER_INVALID_STATUSES.includes(order.status)) return obj;
          return { ...obj, ...spkItemStatusOf(obj, order, itemReceipts.get(String(obj._id || obj.id))?.status) };
        })
      : undefined;
    result.set(key, {
      ...(plainItems ? { items: plainItems } : {}),
      purchaseRequestRef: pick(requests, order.purchaseRequest),
      billedAmount: round(billed, precision),
      payableAmount: options.all ? payable : round(payable, precision),
      advance: {
        amount: order.advanceAmount || 0,
        requested: round(requested, precision),
        paid: round(paid, precision),
        used: round(used, precision),
        available: round(Math.max((order.advanceAmount || 0) - requested, 0), precision),
      },
      advanceState: REORDER_INVALID_STATUSES.includes(order.status) ? null : advanceStateOf(order, related, precision),
      retention: retentionViewOf(order, retentionStates.get(key)),
      precision,
    });
  });
  return result;
};

const publicReorder = ({ idempotencyKey, submissionHash, ...details }) => details;

const baseView = (doc, refs) => {
  const view = doc.toJSON();
  return {
    ...view,
    ...(view.reorder ? { reorder: publicReorder(view.reorder), reorderSourceRef: reorder.sourceRefOf(doc, refs) } : {}),
    ...reorder.sourceView(doc),
    statusLabel: orderStatusLabelOf(doc.status, doc.isService),
    documentLabel: doc.isService ? 'SPK' : 'PO',
  };
};

/** One order with its source, reorder history and approval controls. */
const toView = async (doc, site, actor) => {
  const canApprove = actor && menuAccess.can(actor, MENU.PURCHASE_APPROVAL_REORDER, ACCESS_METHOD.UPDATE);
  const canApprovePrice = actor && menuAccess.can(actor, MENU.PURCHASE_APPROVAL_PRICE, ACCESS_METHOD.UPDATE);
  const canApproveWaiver = actor && menuAccess.can(actor, MENU.PURCHASE_ADVANCE_CANCEL_APPROVAL, ACCESS_METHOD.UPDATE);
  const [summaries, refs, related, segregation, activityLog, priceChangeHistory] = await Promise.all([
    summariesOf([doc], site),
    reorder.sourceRefs([doc], site),
    reorder.relatedReorders(doc._id, site),
    doc.reorder && canApprove ? common.getSegregationOfDuties(site) : false,
    activity.listFor(site, ACTIVITY_DOC_TYPE.PURCHASE_ORDER, doc._id),
    priceChange.getPriceChangeHistory(doc._id, site, canApprovePrice ? actor : null),
  ]);
  const summary = summaries.get(String(doc._id));
  const items = (summary.items || doc.toJSON().items).map((item, index) => ({
    ...item,
    reorderSelectable: !reorder.isShipping(doc.items[index]),
  }));
  return {
    ...baseView(doc, refs),
    ...summary,
    ...related,
    paymentStages: paymentStagesForOrder(doc),
    advanceOnlyPriceChangeEligible: !priceChangePolicyError(doc) && advanceOnlyPriceChangeEligible(doc),
    ...approvalView(doc, canApprove ? actor : null, { segregation }),
    items,
    // CBD's accounting advance and physical lines are one contracted item on screen.
    commercialItems: commercialItemsOf(doc, summary.precision),
    activityLog,
    priceChangeHistory,
    pendingPriceChange:
      priceChangeHistory.find((change) => change.status === priceChange.PRICE_CHANGE_STATUS.PENDING) || null,
    effectivePaymentTermLabel: doc.termSnapshot?.name || doc.paymentTerm?.name || null,
    advanceCancellationApproval: doc.advanceCancellation
      ? approvalView(doc.advanceCancellation, canApproveWaiver ? actor : null, {
          segregation: await common.getSegregationOfDuties(site),
        })
      : null,
  };
};

/**
 * Make the order of an approved procurement: the winning quotation's prices (the final prices where negotiated),
 * taxes, discount and shipping, with each item split by the payment term (DP, termin with their share of the retention, periode). A request
 * of services only becomes a work order (SPK). Runs inside the approval's transaction.
 * @param {PurchaseRequest} request - with the procurement just approved
 * @returns {Promise<PurchaseOrder[]>}
 */
const createFromProcurement = async (request, site, userId, session) => {
  const quote = rules.winnerQuote(request.procurement);
  if (!quote) throw new ApiError(httpStatus.BAD_REQUEST, 'Pengadaan belum punya vendor pemenang');
  await common.getSupplier(idOf(quote.vendor), site);
  const precision = await common.getPrecision(site);
  const isService = rules.isServiceOrder(request.items);
  const snapshot = directTerm(quote.termSnapshot || null, quote.withReceipt);
  const products = await Product.find({
    _id: { $in: request.items.map((item) => idOf(item.product)).filter(Boolean) },
    site,
  })
    .setOptions({ autopopulate: false })
    .session(session);
  const policyErrors = receiptPolicyErrors(request.items, quote, products);
  if (policyErrors.length) throw new ApiError(httpStatus.BAD_REQUEST, policyErrors.join('; '));
  const today = new Date();

  const items = request.items.flatMap((item) => {
    const line = rules.quoteLineOf(quote, item._id);
    return expandOrderLine(
      {
        kind: item.kind,
        requestItem: item._id,
        product: idOf(item.product),
        description: item.description || (item.product && item.product.name) || '',
        specification: line.specification || item.specification || '',
        quantity: item.quantity,
        unit: idOf(item.unit),
        unitPrice: rules.priceOfLine(line),
        tax: idOf(line.tax),
        taxes:
          line.taxRules && line.taxRules.length ? line.taxRules.map((rule) => idOf(rule.tax)) : (line.taxes || []).map(idOf),
        taxRules: (line.taxRules || []).map((rule) => ({
          tax: idOf(rule.tax),
          name: rule.name,
          account: idOf(rule.account),
          rate: rule.rate,
          dppNumerator: rule.dppNumerator,
          dppDenominator: rule.dppDenominator,
          impact: rule.impact,
        })),
      },
      snapshot,
      { startDate: today, precision }
    );
  });
  const shipping = quotationFreight(quote, precision);
  const freightAmount = shipping.total;
  items.forEach((item) => {
    // eslint-disable-next-line no-param-reassign
    if (item.schedule.kind === SCHEDULE_KIND.ADVANCE) item.billOnly = true;
  });

  const discount = rules.quoteDiscountOf(quote);
  const priced = await common.priceDocument(
    {
      items,
      isPriceIncludeTax: quote.isPriceIncludeTax,
      discountType: discount ? discount.type : null,
      discountValue: discount ? discount.value : 0,
      freightAmount,
    },
    site
  );

  // Allocate freight only to physical lines, including zero-value CBD lines whose price lives on the DP line.
  priced.items.forEach((item) => {
    item.freightAmount = 0;
  });
  freightShares({ items: priced.items }, freightAmount, precision).forEach(({ item, amount }) => {
    if (item) item.freightAmount = amount;
  });
  priced.items.forEach((item) => {
    const rawBase = item.quantity * item.unitPrice;
    if (item.schedule && item.schedule.retentionAmount > 0 && rawBase > 0)
      item.schedule.retentionAmount = round(
        ((item.amount - item.discountAmount) * item.schedule.retentionAmount) / rawBase,
        precision
      );
  });
  for (const item of priced.items) {
    for (const tax of item.taxDetails || []) {
      if (!tax.account) {
        tax.account = await common.getMappedAccount(
          site,
          tax.impact === 'deduct' ? 'purchase_withholding_payable' : 'purchase_tax'
        );
      }
    }
  }
  const withReceipt = quote.withReceipt !== false;
  const advanceAmount = advanceAmountOfPriced(priced, snapshot, precision);
  const transactionNumber = await generatePurchaseNumber(site, isService ? 'workOrder' : 'purchaseOrder', { session });
  const [order] = await PurchaseOrder.create(
    [
      {
        ...priced,
        site,
        transactionNumber,
        transactionDate: today,
        expectedDate: addDays(today, quote.leadDays),
        vendor: idOf(quote.vendor),
        purchaseRequest: request._id,
        quote: quote._id,
        isService,
        // goods go where the request says; a work order has no stock, so no warehouse
        warehouse: isService ? null : idOf(request.deliveryWarehouse),
        withReceipt,
        freightSeparate: true,
        shippingMode: shipping.mode,
        shippingStops: shipping.stops,
        paymentTerm: quote.paymentTerm || null,
        termSnapshot: snapshot,
        warranty: quote.warranty || '',
        isPriceIncludeTax: !!quote.isPriceIncludeTax,
        discountType: discount ? discount.type : null,
        discountValue: discount ? discount.value : 0,
        advanceAmount,
        retention: {
          percent: snapshot && snapshot.hasRetention ? snapshot.retentionPercent || 0 : 0,
          maintenanceMonths: snapshot && snapshot.hasRetention ? snapshot.maintenanceMonths || 0 : 0,
          maintenanceDuration: snapshot && snapshot.hasRetention ? snapshot.maintenanceDuration : null,
          maintenanceUnit: snapshot && snapshot.hasRetention ? snapshot.maintenanceUnit : null,
          totalAmount: round(
            priced.items.reduce((sum, item) => sum + ((item.schedule && item.schedule.retentionAmount) || 0), 0),
            precision
          ),
        },
        status: initialOrderStatus({ withReceipt, advanceAmount, items }),
        memo: request.purpose || '',
        createdBy: userId,
        updatedBy: userId,
      },
    ],
    { session }
  );
  logger.info('Purchase order dibuat dari pengadaan', {
    id: order.id,
    transactionNumber,
    purchaseRequest: String(request._id),
  });
  return [order];
};

/** List orders with filters and pagination. */
const getPurchaseOrders = async (site, query = {}, options = {}) => {
  const scope = { site };
  if (query.vendor) scope.vendor = query.vendor;
  if (query.purchaseRequest) scope.purchaseRequest = query.purchaseRequest;
  if (query.isService !== undefined) scope.isService = query.isService;
  if (query.withReceipt !== undefined) scope.withReceipt = query.withReceipt;
  if (query.startDate || query.endDate) {
    scope.transactionDate = {};
    if (query.startDate) scope.transactionDate.$gte = new Date(query.startDate);
    if (query.endDate) scope.transactionDate.$lte = new Date(query.endDate);
  }
  const filter = { ...scope };
  if (query.search) Object.assign(filter, common.numberSearch(query.search));
  if (query.status) filter.status = { $in: [].concat(query.status) };
  const sortField = SORTABLE.includes(query.sortBy) ? query.sortBy : 'transactionDate';
  const sortBy = `${sortField}:${query.sortOrder === 'asc' ? 'asc' : 'desc'}`;
  const metrics = {
    waitingReceipt: countStatus(PO_STATUS.WAITING_RECEIPT),
    partiallyReceived: countStatus(PO_STATUS.PARTIAL_RECEIVED),
    completed: countStatus(PO_STATUS.COMPLETED),
  };
  const [result, summary] = await Promise.all([
    queryList(
      PurchaseOrder,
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
    summarizePurchaseList(PurchaseOrder, scope, metrics),
  ]);
  const [summaries, sourceRefs] = await Promise.all([
    summariesOf(result.results, site, options),
    reorder.sourceRefs(result.results, site),
  ]);
  result.results = result.results.map((doc) => ({ ...baseView(doc, sourceRefs), ...summaries.get(String(doc._id)) }));
  return { ...result, summary };
};

/**
 * Change an order that is only waiting (no goods, bill or payment yet): dates, warehouse, delivery address and memo. Prices and lines come from the approved
 * procurement and cannot change; the withholding (PPh) is set on the bill.
 */
const updatePurchaseOrder = async (orderId, data, site, userId) => {
  const doc = await getPurchaseOrderById(orderId, site);
  common.assertStatus(
    doc,
    PO_EDITABLE_STATUSES,
    'Hanya PO/SPK yang masih menunggu (belum diterima atau ditagih) yang bisa diubah'
  );
  const changesWarehouse = data.warehouse !== undefined && String(data.warehouse) !== String(idOf(doc.warehouse));
  const changesAddress = data.deliveryAddress !== undefined && data.deliveryAddress !== doc.deliveryAddress;
  if (doc.reorder && (changesWarehouse || changesAddress)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Gudang dan alamat pengiriman pesan ulang mengikuti PO/SPK sumber');
  }
  if (data.warehouse && !(await Warehouse.exists({ _id: data.warehouse, site }))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Gudang tidak ditemukan');
  }
  Object.assign(doc, data);
  doc.updatedBy = userId;
  return doc.save();
};

const assertEmailConfigured = () => {
  if (!(config.email && config.email.smtp && config.email.smtp.host)) {
    throw new ApiError(
      httpStatus.SERVICE_UNAVAILABLE,
      'Server email (SMTP) belum dikonfigurasi, email tidak dapat dikirim.'
    );
  }
};

/** Note that the order was sent to the vendor (optional, the status does not change). */
const markSent = (doc, { userId, to = [], cc = [], note, byEmail }) => {
  /* eslint-disable no-param-reassign */
  doc.sentAt = new Date();
  doc.sentBy = userId;
  doc.sentByEmail = byEmail;
  doc.sentTo = to.join(', ');
  doc.sentCc = cc;
  doc.sentNote = (note || '').trim();
  doc.updatedBy = userId;
  /* eslint-enable no-param-reassign */
};

/**
 * Send an order to the vendor (optional, any time until everything is received or billed; the status does not
 * change). Two ways:
 *   - `sendEmail: false`: only mark it sent (the PDF went to the vendor another way, e.g. printed or by chat);
 *   - `sendEmail: true` (default): email it with its PDF attached to the addresses given, else the vendor's emails,
 *     with an optional CC and note, and mark it sent only after the email went out (when the email fails nothing
 *     is recorded and the reason is returned).
 * @param {Object} data - `{ sendEmail?, to?, cc?, note? }` (addresses as a list or comma separated)
 */
const sendPurchaseOrder = async (orderId, data, site, userId) => {
  const doc = await getPurchaseOrderById(orderId, site);
  common.assertStatus(doc, PO_SENDABLE_STATUSES, 'PO/SPK pada status ini tidak bisa dikirim ke vendor');
  if (data.sendEmail === false) {
    markSent(doc, { userId, note: data.note, byEmail: false });
    await doc.save();
    logger.info('PO/SPK ditandai terkirim tanpa email', { id: doc.id, by: userId });
    return doc;
  }
  const vendor = doc.vendor || {};
  const { to, cc } = resolveOrderRecipients({ to: data.to, cc: data.cc, vendorEmails: vendor.emails });
  if (to.length === 0) {
    const name = vendor.companyName || vendor.displayName;
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Email vendor${name ? ` ${name}` : ''} belum diisi. Lengkapi email vendor di Kontak atau isi alamat tujuan.`
    );
  }
  const invalid = invalidEmails([...to, ...cc]);
  if (invalid.length) throw new ApiError(httpStatus.BAD_REQUEST, `Format email belum benar: ${invalid.join(', ')}`);
  assertEmailConfigured();

  const [pdf, precision] = await Promise.all([printPurchaseOrder(doc._id, site), settingService.getDecimalPrecision(site)]);
  const { subject, text } = buildOrderEmail({
    order: doc,
    vendorName: vendor.companyName || vendor.displayName,
    precision,
    message: data.note,
  });
  try {
    // loaded on first use: it opens an SMTP connection check when imported
    // eslint-disable-next-line global-require
    const emailService = require('../../services/email.service');
    await emailService.sendEmail(to, subject, text, {
      cc,
      attachments: [{ filename: pdf.filename, content: pdf.buffer, contentType: 'application/pdf' }],
    });
  } catch (error) {
    logger.warn('Email PO/SPK tidak terkirim', { id: doc.id, error: error.message, code: error.code });
    throw new ApiError(emailFailureStatus(error), describeEmailError(error));
  }

  markSent(doc, { userId, to, cc, note: data.note, byEmail: true });
  await doc.save();
  logger.info('PO/SPK dikirim ke email vendor', { id: doc.id, to, cc, by: userId });
  return doc;
};

/** Close an order: what is left is not awaited any more. */
const closePurchaseOrder = async (orderId, note, site, userId) => {
  const doc = await getPurchaseOrderById(orderId, site);
  common.assertStatus(doc, PO_CLOSABLE_STATUSES, 'PO/SPK pada status ini tidak bisa ditutup');
  doc.status = PO_STATUS.CLOSED;
  doc.closedAt = new Date();
  doc.closedBy = userId;
  doc.closeNote = note;
  doc.updatedBy = userId;
  await doc.save();
  logger.info('Purchase order ditutup', { id: doc.id, by: userId });
  return doc;
};

/**
 * Void an order that nothing was received, billed or paid for. Its request goes back to procurement so another
 * vendor can be chosen.
 */
const voidPurchaseOrder = async (orderId, reason, site, userId) => {
  // eslint-disable-next-line global-require
  const requestService = require('../purchaseRequest/purchaseRequest.service');
  // eslint-disable-next-line global-require
  const { PurchasePaymentRequest } = require('../purchasePayment/paymentRequest.model');
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const doc = await getPurchaseOrderById(orderId, site, { session });
    common.assertStatus(doc, PO_VOIDABLE_STATUSES, 'PO/SPK yang sudah diterima atau ditagih tidak bisa dibatalkan');
    if (doc.items.some((i) => i.receivedQty > 0 || i.billedQty > 0)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Batalkan penerimaan dan faktur PO/SPK ini terlebih dahulu');
    }
    const advance = await PurchasePaymentRequest.findOne({
      site,
      purchaseOrder: doc._id,
      status: { $nin: ['CANCELLED', 'REJECTED'] },
    }).session(session);
    if (advance) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Ada payment request uang muka ${advance.transactionNumber} untuk PO/SPK ini; batalkan dulu`
      );
    }
    doc.status = PO_STATUS.VOID;
    doc.voidReason = reason;
    doc.updatedBy = userId;
    await doc.save({ session });
    if (!doc.reorder) await requestService.reopenProcurement(doc.purchaseRequest, doc._id, site, userId, session);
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

/** Resolve the order's workflow status from the current bills, DP and retention. */
const orderStatusContextOf = async (order, site, session) => {
  // eslint-disable-next-line global-require
  const { PurchaseBill } = require('../purchaseBill/purchaseBill.model');
  // eslint-disable-next-line global-require
  const { BILL_STATUS, BILL_KIND } = require('../purchaseBill/purchaseBill.constant');
  const bills = await PurchaseBill.find({ site, 'items.purchaseOrder': order._id, status: { $ne: BILL_STATUS.VOID } })
    .setOptions({ autopopulate: false })
    .select('status remainingAmount')
    .session(session || null);
  const billsSettled =
    bills.length > 0 && bills.every((bill) => bill.status !== BILL_STATUS.DRAFT && (bill.remainingAmount || 0) <= 0);
  const releases = await PurchaseBill.find({
    site,
    kind: BILL_KIND.RETENTION_RELEASE,
    'retentionRelease.purchaseOrder': order._id,
    status: { $ne: BILL_STATUS.VOID },
  })
    .setOptions({ autopopulate: false })
    .select('status remainingAmount')
    .session(session || null);
  const retentionOpen =
    balanceOf(order.retention || {}) > 0 ||
    releases.some((bill) => bill.status === BILL_STATUS.DRAFT || (bill.remainingAmount || 0) > 0);
  const advance = await advanceStateFor(order, site, session);
  const status = deriveOrderStatus(order, { billsSettled, retentionOpen, advancePending: !!advance && !advance.paid });
  return { status, billsSettled, releases };
};

/**
 * Set the status of open orders again from their receipts, bills and payments (after a receipt, bill, payment or
 * return changed). Closed and void orders keep their status.
 * @param {Array<string>} orderIds
 */
const refreshOrderStatus = async (orderIds, site, session) => {
  const ids = [...new Set(orderIds.filter(Boolean).map(String))];
  // eslint-disable-next-line no-restricted-syntax
  for (const orderId of ids) {
    // eslint-disable-next-line no-await-in-loop
    const order = await PurchaseOrder.findOne({ _id: orderId, site }).session(session || null);
    if (order && PO_OPEN_STATUSES.includes(order.status)) {
      // eslint-disable-next-line no-await-in-loop
      const { status, billsSettled, releases } = await orderStatusContextOf(order, site, session);
      // the maintenance period counts from the day the last termin was paid
      const terminPaid = billsSettled && (order.retention || {}).heldAmount > 0 && status === PO_STATUS.MAINTENANCE;
      let changed = false;
      if (terminPaid && !order.retention.maintenanceFrom) {
        order.retention.maintenanceFrom = new Date();
        changed = true;
      }
      if (!billsSettled && order.retention && order.retention.maintenanceFrom && releases.length === 0) {
        order.retention.maintenanceFrom = null;
        changed = true;
      }
      if (changed && status === order.status) {
        // eslint-disable-next-line no-await-in-loop
        await order.save({ session });
      }
      if (status !== order.status) {
        order.status = status;
        // eslint-disable-next-line no-await-in-loop
        await order.save({ session });
      }
    }
  }
};

/** Add uploaded files to an order that is not void. */
const addPurchaseOrderAttachments = async (orderId, files, site) => {
  const doc = await getPurchaseOrderById(orderId, site);
  if ([PO_STATUS.VOID, ...REORDER_INVALID_STATUSES].includes(doc.status)) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Lampiran tidak bisa ditambahkan pada PO/SPK yang belum berlaku atau dibatalkan'
    );
  }
  return common.addAttachments(doc, files, site);
};

module.exports = {
  toView,
  advanceStateFor,
  assertAdvancePaid,
  isBillOnly,
  getPurchaseOrderById,
  createFromProcurement,
  getPurchaseOrders,
  updatePurchaseOrder,
  sendPurchaseOrder,
  closePurchaseOrder,
  voidPurchaseOrder,
  refreshOrderStatus,
  orderStatusContextOf,
  addPurchaseOrderAttachments,
};
