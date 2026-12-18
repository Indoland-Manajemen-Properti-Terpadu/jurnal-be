/** A return is posted (journal made) from a draft; a draft is deleted, a posted one is voided. */
const RETURN_STATUS = {
  DRAFT: 'DRAFT',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  REJECTED: 'REJECTED',
  POSTED: 'POSTED',
  VOID: 'VOID',
};

/**
 * How a return is settled: it takes the amount off what the invoice still owes (anything above that becomes
 * credit with the customer), or all of it becomes credit with the customer. No cash is paid back.
 */
const SETTLEMENT = {
  REDUCE_INVOICE: 'REDUCE_INVOICE',
  CUSTOMER_CREDIT: 'CUSTOMER_CREDIT',
};

const RETURN_REASONS = [
  'Salah tagih',
  'Jasa tidak jadi dilaksanakan',
  'Komplain kualitas',
  'Barang dikembalikan',
  'Lainnya',
];

/** Actions of a return, for `assertTransition`. */
const RETURN_ACTION = {
  UPDATE: 'update',
  POST: 'post',
  VOID: 'void',
  DELETE: 'delete',
  REFUND: 'refund',
  UNREFUND: 'unrefund',
};

module.exports = { RETURN_STATUS, SETTLEMENT, RETURN_REASONS, RETURN_ACTION };
