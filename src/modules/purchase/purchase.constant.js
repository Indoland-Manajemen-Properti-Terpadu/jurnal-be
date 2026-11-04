/** `NumberFormat.type` of each purchase document. */
const PURCHASE_NUMBER_TYPES = [
  'purchaseRequest',
  'purchaseOrder',
  'goodsReceipt',
  'bill',
  'paymentVoucher',
  'purchaseReturn',
];

/** Used when the site has no active number format for the type, e.g. `PO-2026-00001`. */
const DEFAULT_NUMBER_PREFIX = {
  purchaseRequest: 'PR',
  purchaseOrder: 'PO',
  goodsReceipt: 'GR',
  bill: 'BILL',
  paymentVoucher: 'PV',
  purchaseReturn: 'RET',
};

/** `sourceType` of the journals created by purchase documents. */
const JOURNAL_SOURCE = {
  RECEIPT: 'PURCHASE_RECEIPT',
  RETURN: 'PURCHASE_RETURN',
  ADVANCE: 'PURCHASE_ADVANCE',
  ADVANCE_APPLICATION: 'PURCHASE_ADVANCE_APPLICATION',
  BILL: 'PURCHASE_BILL',
  PAYMENT: 'PURCHASE_PAYMENT',
};

module.exports = {
  PURCHASE_NUMBER_TYPES,
  DEFAULT_NUMBER_PREFIX,
  JOURNAL_SOURCE,
};
