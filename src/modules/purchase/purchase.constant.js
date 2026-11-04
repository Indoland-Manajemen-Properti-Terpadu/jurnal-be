const { MENU } = require('../../constant/roles');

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

/** Documents that need approval before they continue in the flow. */
const APPROVAL_DOC = {
  PR: 'PR',
  PO: 'PO',
  PAYMENT: 'PAYMENT',
  // extra level for a PO or payment whose amount reaches `GeneralSetting.purchaseHighValueLimit`
  HIGH: 'HIGH',
};

/** Permission of each approval level (each level is its own menu so it can be granted separately). */
const APPROVAL_MENU = {
  [APPROVAL_DOC.PR]: MENU.PURCHASE_APPROVAL_PR,
  [APPROVAL_DOC.PO]: MENU.PURCHASE_APPROVAL_PO,
  [APPROVAL_DOC.PAYMENT]: MENU.PURCHASE_APPROVAL_PAY,
  [APPROVAL_DOC.HIGH]: MENU.PURCHASE_APPROVAL_HIGH,
};

const APPROVAL_LABEL = {
  [APPROVAL_DOC.PR]: 'persetujuan PR',
  [APPROVAL_DOC.PO]: 'persetujuan PO',
  [APPROVAL_DOC.PAYMENT]: 'persetujuan pembayaran',
  [APPROVAL_DOC.HIGH]: 'persetujuan nominal besar',
};

/**
 * Levels in order for each document. One level per document for now; adding a level here (and its menu in
 * `APPROVAL_MENU`) makes the document go through every level. The flow is copied onto the document when it
 * is submitted, so changing it does not affect documents that are already waiting.
 */
const APPROVAL_FLOWS = {
  [APPROVAL_DOC.PR]: [APPROVAL_DOC.PR],
  [APPROVAL_DOC.PO]: [APPROVAL_DOC.PO],
  [APPROVAL_DOC.PAYMENT]: [APPROVAL_DOC.PAYMENT],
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
  APPROVAL_DOC,
  APPROVAL_MENU,
  APPROVAL_LABEL,
  APPROVAL_FLOWS,
  JOURNAL_SOURCE,
};
