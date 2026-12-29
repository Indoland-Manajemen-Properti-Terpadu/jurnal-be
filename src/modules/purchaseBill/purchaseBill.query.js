const { periodFilter } = require('../purchase/purchase.period');
const { BILL_TYPE, BILL_PAYABLE_STATUSES, BILL_STATUS, BILL_DISPLAY_STATUS } = require('./purchaseBill.constant');
const { jakartaDay } = require('./purchaseBill.aging');

/** Shared list, summary and export scope. Multiple tags match any selected tag (OR), within all other filters. */
const buildPurchaseBillFilter = (site, query = {}, { search, now = new Date() } = {}) => {
  const scope = { site };
  if (query.type && query.type !== 'all') {
    scope.type = query.type;
  } else if (!query.type) {
    // Existing PurchaseBill records predate the discriminator and are vendor invoices.
    scope.$or = [{ type: BILL_TYPE.INVOICE }, { type: { $exists: false } }];
  }
  if (query.vendor) scope.vendor = query.vendor;
  if (query.tag) scope.tags = Array.isArray(query.tag) ? { $in: query.tag } : query.tag;
  if (query.source) scope.source = query.source;
  if (query.purchaseOrder) scope.purchaseOrders = query.purchaseOrder;
  if (query.goodsReceipt) scope.goodsReceipts = query.goodsReceipt;
  Object.assign(scope, periodFilter(query));
  const filter = { ...scope };
  if (search) {
    if (filter.$or) {
      filter.$and = [...(filter.$and || []), { $or: filter.$or }, search];
      delete filter.$or;
    } else {
      Object.assign(filter, search);
    }
  }
  if (query.status) filter.status = { $in: [].concat(query.status) };
  if (query.payable) {
    filter.status = { $in: BILL_PAYABLE_STATUSES };
    filter.remainingAmount = { $gt: 0 };
  }
  const today = jakartaDay(now).toDate();
  if (query.overdue || query.displayStatus === BILL_DISPLAY_STATUS.OVERDUE) {
    filter.status = { $in: BILL_PAYABLE_STATUSES };
    filter.remainingAmount = { $gt: 0 };
    filter.dueDate = { $lt: today };
  } else if (query.displayStatus === BILL_DISPLAY_STATUS.UNPAID) {
    filter.status = { $in: BILL_PAYABLE_STATUSES };
    filter.remainingAmount = { $gt: 0 };
    filter.dueDate = { $gte: today };
  } else if (query.displayStatus === BILL_DISPLAY_STATUS.PAID) {
    filter.status = { $in: [...BILL_PAYABLE_STATUSES, BILL_STATUS.PAID] };
    filter.remainingAmount = { $lte: 0 };
  } else if (query.displayStatus === BILL_DISPLAY_STATUS.DRAFT || query.displayStatus === BILL_DISPLAY_STATUS.VOID) {
    filter.status = query.displayStatus;
  }
  return filter;
};

module.exports = { buildPurchaseBillFilter };
