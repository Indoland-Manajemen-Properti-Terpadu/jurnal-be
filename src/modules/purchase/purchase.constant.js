/** `NumberFormat.type` of each purchase document. */
const PURCHASE_NUMBER_TYPES = [
  'purchaseRequest',
  'purchaseOrder',
  'goodsReceipt',
  'bill',
  'paymentVoucher',
  'purchaseReturn',
];

/** `NumberFormat.type` of sale documents numbered by the same atomic generator as purchase documents. */
const SALE_NUMBER_TYPES = ['saleQuote', 'saleOrder', 'saleReturn'];

/** `NumberFormat.type` of stock documents. */
const STOCK_NUMBER_TYPES = ['stockTransfer'];

/** Used when the site has no active number format for the type, e.g. `PO/2026/00001`. */
const DEFAULT_NUMBER_PREFIX = {
  saleQuote: 'PNW',
  saleOrder: 'SO',
  saleReturn: 'RTR',
  purchaseRequest: 'PR',
  purchaseOrder: 'PO',
  goodsReceipt: 'GR',
  bill: 'BILL',
  paymentVoucher: 'PV',
  purchaseReturn: 'RET',
  stockTransfer: 'PDH',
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
  SALE_NUMBER_TYPES,
  STOCK_NUMBER_TYPES,
  DEFAULT_NUMBER_PREFIX,
  JOURNAL_SOURCE,
};
