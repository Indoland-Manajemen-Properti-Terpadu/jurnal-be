/** `NumberFormat.type` of each purchase document. */
const PURCHASE_NUMBER_TYPES = [
  'purchaseRequest',
  'purchaseOrder',
  // a purchase order of services only (SPK, Surat Perintah Kerja)
  'workOrder',
  // goods receipt (FPB) and service acceptance (BAPP)
  'goodsReceipt',
  'serviceAcceptance',
  'bill',
  'paymentRequest',
  'paymentVoucher',
  'cashAdvance',
  'purchaseReturn',
];

/** `NumberFormat.type` of sale documents numbered by the same atomic generator as purchase documents. */
const SALE_NUMBER_TYPES = ['saleQuote', 'saleOrder', 'saleReturn'];

/** `NumberFormat.type` of stock documents. */
const STOCK_NUMBER_TYPES = ['stockTransfer', 'stockOpname'];

/** `NumberFormat.type` of expense (biaya) documents: the expense and the payment of an unpaid one. */
const EXPENSE_NUMBER_TYPES = ['expense', 'expensePayment'];

/**
 * Used when the site has no active number format for the type, e.g. `FPPBJ/2026/11/0001` (see `formatDefaultNumber`).
 */
const DEFAULT_NUMBER_PREFIX = {
  saleQuote: 'PNW',
  saleOrder: 'SO',
  saleReturn: 'RTR',
  purchaseRequest: 'FPPBJ',
  purchaseOrder: 'PO',
  workOrder: 'SPK',
  goodsReceipt: 'FPB',
  serviceAcceptance: 'BAPP',
  bill: 'FKT',
  paymentRequest: 'PR',
  paymentVoucher: 'PV',
  cashAdvance: 'CA',
  purchaseReturn: 'RB',
  stockTransfer: 'PDH',
  stockOpname: 'SO',
  expense: 'EXP',
  expensePayment: 'EXPPAY',
};

/** `sourceType` of the journals created by purchase documents. */
const JOURNAL_SOURCE = {
  RECEIPT: 'PURCHASE_RECEIPT',
  RETURN: 'PURCHASE_RETURN',
  RETURN_REFUND: 'PURCHASE_RETURN_REFUND',
  ADVANCE: 'PURCHASE_ADVANCE',
  ADVANCE_APPLICATION: 'PURCHASE_ADVANCE_APPLICATION',
  BILL: 'PURCHASE_BILL',
  BILL_VARIANCE_RECLASSIFICATION: 'PURCHASE_BILL_VARIANCE_RECLASSIFICATION',
  PAYMENT: 'PURCHASE_PAYMENT',
  CASH_ADVANCE: 'CASH_ADVANCE',
};

module.exports = {
  PURCHASE_NUMBER_TYPES,
  SALE_NUMBER_TYPES,
  STOCK_NUMBER_TYPES,
  EXPENSE_NUMBER_TYPES,
  DEFAULT_NUMBER_PREFIX,
  JOURNAL_SOURCE,
};
