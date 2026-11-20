/**
 * An order can be invoiced in parts: PARTIALLY_INVOICED while some quantity is invoiced and some is left, COMPLETED when
 * nothing is left. Voiding an invoice gives its quantity back (see `statusFromProgress` in saleOrder.logic.js).
 */
const ORDER_STATUS = {
  DRAFT: 'DRAFT',
  WAITING_CONFIRMATION: 'WAITING_CONFIRMATION',
  CONFIRMED: 'CONFIRMED',
  PARTIALLY_INVOICED: 'PARTIALLY_INVOICED',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
};

const ORDER_ACTION = {
  UPDATE: 'update',
  SEND: 'send',
  CONFIRM: 'confirm',
  CANCEL: 'cancel',
  DELETE: 'delete',
  INVOICE: 'invoice',
  RESEND: 'resend',
};

module.exports = { ORDER_STATUS, ORDER_ACTION };
