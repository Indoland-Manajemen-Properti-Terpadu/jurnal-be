/** SENT is shown as "Menunggu Jawaban"; EXPIRED is never stored, see `getDisplayStatus` in saleQuote.logic.js. */
const QUOTE_STATUS = {
  DRAFT: 'DRAFT',
  SENT: 'SENT',
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
  VOID: 'VOID',
};

const QUOTE_ACTION = {
  UPDATE: 'update',
  SEND: 'send',
  ACCEPT: 'accept',
  REJECT: 'reject',
  VOID: 'void',
  REVISE: 'revise',
  RESEND: 'resend',
  DELETE: 'delete',
};

/** A contact is a customer unless it is only a supplier or an employee (`Contact.contactType`). */
const NON_CUSTOMER_CONTACT_TYPES = ['Supplier', 'Karyawan'];

module.exports = { QUOTE_STATUS, QUOTE_ACTION, NON_CUSTOMER_CONTACT_TYPES };
