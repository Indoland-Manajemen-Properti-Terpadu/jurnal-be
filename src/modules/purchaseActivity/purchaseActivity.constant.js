/** Documents whose actions are logged. */
const ACTIVITY_DOC_TYPE = {
  PURCHASE_REQUEST: 'PURCHASE_REQUEST',
  PURCHASE_ORDER: 'PURCHASE_ORDER',
  GOODS_RECEIPT: 'GOODS_RECEIPT',
  PAYMENT_REQUEST: 'PAYMENT_REQUEST',
};

/** What was done to the document. */
const ACTIVITY_ACTION = {
  CREATE: 'CREATE',
  SUBMIT: 'SUBMIT',
  VERIFY: 'VERIFY',
  RETURN: 'RETURN',
  APPROVE: 'APPROVE',
  REJECT: 'REJECT',
  CANCEL: 'CANCEL',
  VOID: 'VOID',
};

const ACTIVITY_ACTION_LABEL = {
  [ACTIVITY_ACTION.CREATE]: 'Dicatat',
  [ACTIVITY_ACTION.SUBMIT]: 'Diajukan',
  [ACTIVITY_ACTION.VERIFY]: 'Diverifikasi',
  [ACTIVITY_ACTION.RETURN]: 'Dikembalikan',
  [ACTIVITY_ACTION.APPROVE]: 'Disetujui',
  [ACTIVITY_ACTION.REJECT]: 'Ditolak',
  [ACTIVITY_ACTION.CANCEL]: 'Dibatalkan',
  [ACTIVITY_ACTION.VOID]: 'Dibatalkan (void)',
};

/** A permintaan pembelian goes through two flows: the request itself and its procurement (pengadaan). */
const ACTIVITY_STAGE = {
  REQUEST: 'REQUEST',
  PROCUREMENT: 'PROCUREMENT',
  REORDER: 'REORDER',
};

const ACTIVITY_STAGE_LABEL = {
  [ACTIVITY_STAGE.REQUEST]: 'Permintaan',
  [ACTIVITY_STAGE.PROCUREMENT]: 'Pengadaan',
  [ACTIVITY_STAGE.REORDER]: 'Approval pesan ulang',
};

module.exports = {
  ACTIVITY_DOC_TYPE,
  ACTIVITY_ACTION,
  ACTIVITY_ACTION_LABEL,
  ACTIVITY_STAGE,
  ACTIVITY_STAGE_LABEL,
};
