const moment = require('moment');
const { SALE_STATUS } = require('./sale.constant');
const { hasPostedReturn } = require('../saleReturn/saleReturn.logic');

/**
 * The four statuses shown to users. They are derived from the stored status, the remaining amount and the due date,
 * so "Jatuh Tempo" stays correct as time passes without a job that rewrites sales.
 */
const SALE_DISPLAY_STATUS = {
  DRAFT: 'DRAFT',
  UNPAID: 'UNPAID',
  PAID: 'PAID',
  OVERDUE: 'OVERDUE',
  VOID: 'VOID',
};

/**
 * Extra codes of the list filter that are not display statuses: a sale keeps one display status, but it can also be
 * partly paid (PARTIAL_PAID: some of it received, some still owed) or have a posted return (RETURNED).
 */
const SALE_FILTER_ONLY_STATUS = {
  PARTIAL_PAID: 'PARTIAL_PAID',
  RETURNED: 'RETURNED',
};

const SALE_FILTER_ONLY_STATUS_LABEL = {
  PARTIAL_PAID: 'Dibayar Sebagian',
  RETURNED: 'Diretur',
};

const SALE_DISPLAY_STATUS_LABEL = {
  DRAFT: 'Draft',
  UNPAID: 'Belum Lunas',
  PAID: 'Lunas',
  OVERDUE: 'Jatuh Tempo',
  VOID: 'Void',
};

/**
 * Work out the status a user sees for a sale.
 * @param {{status: string, remainingAmount?: number, dueDate?: Date}} sale
 * @param {Date} [now]
 * @returns {{code: string, label: string}}
 */
const getDisplayStatus = (sale, now = new Date()) => {
  let code;
  if (sale.status === SALE_STATUS.VOID) {
    code = SALE_DISPLAY_STATUS.VOID;
  } else if (sale.status === SALE_STATUS.DRAFT) {
    code = SALE_DISPLAY_STATUS.DRAFT;
  } else if (sale.status === SALE_STATUS.PAID || !(sale.remainingAmount > 0)) {
    code = SALE_DISPLAY_STATUS.PAID;
  } else if (sale.dueDate && moment(sale.dueDate).isBefore(moment(now).startOf('day'))) {
    code = SALE_DISPLAY_STATUS.OVERDUE;
  } else {
    code = SALE_DISPLAY_STATUS.UNPAID;
  }
  return { code, label: SALE_DISPLAY_STATUS_LABEL[code] };
};

/**
 * Mongo filter that selects the sales whose display status is `code` (the same rules as getDisplayStatus).
 * @param {string} code - one of SALE_DISPLAY_STATUS
 * @param {Date} [now]
 * @returns {Object}
 */
const buildDisplayStatusFilter = (code, now = new Date()) => {
  const today = moment(now).startOf('day').toDate();
  const open = {
    status: { $nin: [SALE_STATUS.DRAFT, SALE_STATUS.VOID, SALE_STATUS.PAID] },
    remainingAmount: { $gt: 0 },
  };

  switch (code) {
    case SALE_DISPLAY_STATUS.DRAFT:
      return { status: SALE_STATUS.DRAFT };
    case SALE_DISPLAY_STATUS.VOID:
      return { status: SALE_STATUS.VOID };
    case SALE_DISPLAY_STATUS.PAID:
      return {
        status: { $nin: [SALE_STATUS.DRAFT, SALE_STATUS.VOID] },
        $or: [{ status: SALE_STATUS.PAID }, { remainingAmount: { $lte: 0 } }],
      };
    case SALE_DISPLAY_STATUS.OVERDUE:
      return { ...open, dueDate: { $lt: today } };
    case SALE_DISPLAY_STATUS.UNPAID:
      return { ...open, dueDate: { $gte: today } };
    case SALE_FILTER_ONLY_STATUS.PARTIAL_PAID:
      return { ...open, paidAmount: { $gt: 0 } };
    case SALE_FILTER_ONLY_STATUS.RETURNED:
      return {
        status: { $nin: [SALE_STATUS.DRAFT, SALE_STATUS.VOID] },
        $or: [{ returnedAmount: { $gt: 0 } }, { 'items.returnedQty': { $gt: 0 } }],
      };
    default:
      return {};
  }
};

/**
 * Normalise a `paymentStatus` query value ("UNPAID,PAID", ["UNPAID", "PAID"] or a single code) into a list of codes.
 * @param {string|string[]|undefined} value
 * @returns {string[]}
 */
const parseDisplayStatuses = (value) => {
  if (!value) return [];
  const list = Array.isArray(value) ? value : String(value).split(',');
  return [...new Set(list.map((code) => String(code).trim()).filter(Boolean))];
};

/**
 * Mongo filter for the list's status tabs: any of the given display statuses, optionally without drafts.
 * Returns null when neither narrows the list.
 * @param {string|string[]} [paymentStatus] - one or more display status codes
 * @param {boolean} [excludeDraft]
 * @param {Date} [now]
 * @returns {Object|null}
 */
const buildPaymentStatusFilter = (paymentStatus, excludeDraft = false, now = new Date()) => {
  const conditions = [];
  const codes = parseDisplayStatuses(paymentStatus);
  if (codes.length === 1) {
    conditions.push(buildDisplayStatusFilter(codes[0], now));
  } else if (codes.length > 1) {
    conditions.push({ $or: codes.map((code) => buildDisplayStatusFilter(code, now)) });
  }
  if (excludeDraft) conditions.push({ status: { $ne: SALE_STATUS.DRAFT } });

  if (conditions.length === 0) return null;
  return conditions.length === 1 ? conditions[0] : { $and: conditions };
};

/**
 * Filter on the transaction date, whole days inclusive. Returns null when no date is given.
 * @param {Date|string} [startDate]
 * @param {Date|string} [endDate]
 * @returns {Object|null}
 */
const buildTransactionDateFilter = (startDate, endDate) => {
  if (!startDate && !endDate) return null;
  const range = {};
  if (startDate) range.$gte = moment(startDate).startOf('day').toDate();
  if (endDate) range.$lte = moment(endDate).endOf('day').toDate();
  return range;
};

/**
 * What the current user may do with a sale from the UI, so the frontend does not copy the business rules.
 * A sale pushed through the API token (proapps) can only be changed through that channel, never from the UI.
 * `voidBlockedReason` says why void is not possible (null when it is), so the UI can show it next to the disabled action.
 * @param {{status: string, paidAmount?: number, createdByApi?: boolean, returnedAmount?: number, items?: Array}} sale
 * @returns {{canEdit: boolean, canDelete: boolean, canVoid: boolean, voidBlockedReason: string|null}}
 */
const getSaleActions = (sale) => {
  const manageable = !sale.createdByApi;
  let voidBlockedReason = null;
  if (sale.status === SALE_STATUS.VOID) voidBlockedReason = 'Faktur sudah di-void';
  else if (sale.status === SALE_STATUS.DRAFT) voidBlockedReason = 'Faktur draft dihapus, bukan di-void';
  else if (sale.paidAmount > 0) voidBlockedReason = 'Faktur sudah punya pembayaran. Hapus pembayarannya terlebih dahulu';
  else if (hasPostedReturn(sale))
    voidBlockedReason = 'Faktur punya retur yang sudah terbit. Batalkan returnnya terlebih dahulu';
  return {
    canEdit: manageable && sale.status !== SALE_STATUS.PAID && sale.status !== SALE_STATUS.VOID,
    canDelete: manageable && sale.status === SALE_STATUS.DRAFT && !(sale.paidAmount > 0),
    canVoid: manageable && !voidBlockedReason,
    voidBlockedReason,
  };
};

/** Flags next to the display status: the sale is partly paid / has a posted return. */
const getSaleFlags = (sale) => ({
  isPartiallyPaid:
    sale.status !== SALE_STATUS.DRAFT &&
    sale.status !== SALE_STATUS.VOID &&
    sale.status !== SALE_STATUS.PAID &&
    sale.remainingAmount > 0 &&
    sale.paidAmount > 0,
  hasReturn: sale.status !== SALE_STATUS.DRAFT && sale.status !== SALE_STATUS.VOID && hasPostedReturn(sale),
});

module.exports = {
  SALE_DISPLAY_STATUS,
  SALE_DISPLAY_STATUS_LABEL,
  SALE_FILTER_ONLY_STATUS,
  SALE_FILTER_ONLY_STATUS_LABEL,
  getDisplayStatus,
  buildDisplayStatusFilter,
  parseDisplayStatuses,
  buildPaymentStatusFilter,
  buildTransactionDateFilter,
  getSaleActions,
  getSaleFlags,
};
