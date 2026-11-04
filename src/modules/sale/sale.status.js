const moment = require('moment');
const { SALE_STATUS } = require('./sale.constant');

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
    default:
      return {};
  }
};

module.exports = { SALE_DISPLAY_STATUS, SALE_DISPLAY_STATUS_LABEL, getDisplayStatus, buildDisplayStatusFilter };
