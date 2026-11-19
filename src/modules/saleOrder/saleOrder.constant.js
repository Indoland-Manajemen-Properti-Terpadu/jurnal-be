/** COMPLETED is set when an invoice is made from the order, and undone when that invoice is voided. */
const ORDER_STATUS = {
  DRAFT: 'DRAFT',
  WAITING_CONFIRMATION: 'WAITING_CONFIRMATION',
  CONFIRMED: 'CONFIRMED',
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
