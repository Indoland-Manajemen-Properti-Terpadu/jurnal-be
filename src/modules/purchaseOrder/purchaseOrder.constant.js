/**
 * Purchase order (PO) or work order (SPK, every item a service). Made from an approved procurement. Sending it to the
 * vendor is optional and is not a status (only `sentAt` and the note on the order).
 * The status follows the down payment (DP), receipts, bills and payments (`deriveOrderStatus`):
 *   with FPB/BAPP:    WAITING_ADVANCE -> WAITING_RECEIPT -> PARTIAL_RECEIVED -> RECEIVED -> (MAINTENANCE) -> COMPLETED
 *   without FPB/BAPP: WAITING_ADVANCE -> WAITING_BILL -> BILLED -> (MAINTENANCE) -> COMPLETED
 * WAITING_ADVANCE only for an order with a DP that is not paid yet. MAINTENANCE: fully billed and paid except the
 * retention, which is held until the maintenance period is over and released (then COMPLETED).
 * CLOSED: what is left is not awaited any more. VOID: cancelled.
 */
const PO_STATUS = {
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  REJECTED: 'REJECTED',
  WAITING_ADVANCE: 'WAITING_ADVANCE',
  WAITING_RECEIPT: 'WAITING_RECEIPT',
  WAITING_BILL: 'WAITING_BILL',
  PARTIAL_RECEIVED: 'PARTIAL_RECEIVED',
  RECEIVED: 'RECEIVED',
  BILLED: 'BILLED',
  MAINTENANCE: 'MAINTENANCE',
  COMPLETED: 'COMPLETED',
  CLOSED: 'CLOSED',
  VOID: 'VOID',
};

const PO_STATUS_LABEL = {
  [PO_STATUS.PENDING_APPROVAL]: 'Menunggu approval',
  [PO_STATUS.REJECTED]: 'Ditolak',
  [PO_STATUS.WAITING_ADVANCE]: 'Menunggu uang muka',
  [PO_STATUS.WAITING_RECEIPT]: 'Menunggu penerimaan',
  [PO_STATUS.WAITING_BILL]: 'Menunggu tagihan',
  [PO_STATUS.PARTIAL_RECEIVED]: 'Diterima sebagian',
  [PO_STATUS.RECEIVED]: 'Diterima penuh',
  [PO_STATUS.BILLED]: 'Ditagih penuh',
  [PO_STATUS.MAINTENANCE]: 'Masa pemeliharaan',
  [PO_STATUS.COMPLETED]: 'Selesai',
  [PO_STATUS.CLOSED]: 'Ditutup',
  [PO_STATUS.VOID]: 'Dibatalkan',
};

const SPK_STATUS_LABEL = {
  ...PO_STATUS_LABEL,
  [PO_STATUS.PARTIAL_RECEIVED]: 'Dikerjakan sebagian',
  [PO_STATUS.RECEIVED]: 'Selesai dikerjakan',
};

const orderStatusLabelOf = (status, isService = false) =>
  (isService ? SPK_STATUS_LABEL[status] : PO_STATUS_LABEL[status]) || status;

/** Status per item SPK (rincian pekerjaan jasa). */
const SPK_ITEM_STATUS = {
  BILLED: 'BILLED',
  UNBILLED: 'UNBILLED',
  WAITING_BILL: 'WAITING_BILL',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  BAPP_REJECTED: 'BAPP_REJECTED',
  WAITING_BAPP: 'WAITING_BAPP',
};

const SPK_ITEM_STATUS_LABEL = {
  [SPK_ITEM_STATUS.BILLED]: 'Sudah difaktur',
  [SPK_ITEM_STATUS.UNBILLED]: 'Belum difaktur',
  [SPK_ITEM_STATUS.WAITING_BILL]: 'Menunggu tagihan',
  [SPK_ITEM_STATUS.PENDING_APPROVAL]: 'Menunggu approval',
  [SPK_ITEM_STATUS.BAPP_REJECTED]: 'BAPP ditolak',
  [SPK_ITEM_STATUS.WAITING_BAPP]: 'Menunggu BAPP',
};

/** Statuses of an order still waiting for its DP, goods/services or bills. */
const PO_WAITING_STATUSES = [PO_STATUS.WAITING_ADVANCE, PO_STATUS.WAITING_RECEIPT, PO_STATUS.WAITING_BILL];

/** A PO can be edited (date, warehouse, notes) while it is only waiting. */
const PO_EDITABLE_STATUSES = PO_WAITING_STATUSES;

/** Goods or services can be received against a PO in these statuses (before the DP is paid the DP gate answers). */
const PO_RECEIVABLE_STATUSES = [PO_STATUS.WAITING_RECEIPT, PO_STATUS.PARTIAL_RECEIVED];

/** A PO that is not void can be billed (a closed PO still for what was received). */
const PO_BILLABLE_STATUSES = [
  ...PO_WAITING_STATUSES,
  PO_STATUS.PARTIAL_RECEIVED,
  PO_STATUS.RECEIVED,
  PO_STATUS.BILLED,
  PO_STATUS.MAINTENANCE,
  PO_STATUS.COMPLETED,
  PO_STATUS.CLOSED,
];

/** A PO can be closed (nothing more is awaited) in these statuses. */
const PO_CLOSABLE_STATUSES = [...PO_WAITING_STATUSES, PO_STATUS.PARTIAL_RECEIVED, PO_STATUS.RECEIVED, PO_STATUS.BILLED];

/** A PO can be voided until something was received, billed or paid for it (checked by the service). */
const PO_VOIDABLE_STATUSES = PO_WAITING_STATUSES;

/** The order can be (re)sent to the vendor until everything is received or billed. */
const PO_SENDABLE_STATUSES = [...PO_WAITING_STATUSES, PO_STATUS.PARTIAL_RECEIVED];

/** A PO can take a down payment until it is completed, closed or void. */
const PO_ADVANCE_STATUSES = [...PO_CLOSABLE_STATUSES];

/** Statuses the service derives again after a DP, receipt, bill or payment changes. */
const PO_OPEN_STATUSES = [
  ...PO_WAITING_STATUSES,
  PO_STATUS.PARTIAL_RECEIVED,
  PO_STATUS.RECEIVED,
  PO_STATUS.BILLED,
  PO_STATUS.MAINTENANCE,
  PO_STATUS.COMPLETED,
];

const REORDER_INACTIVE_STATUSES = [PO_STATUS.COMPLETED, PO_STATUS.CLOSED, PO_STATUS.VOID, PO_STATUS.REJECTED];
const REORDER_INVALID_STATUSES = [PO_STATUS.PENDING_APPROVAL, PO_STATUS.REJECTED];

module.exports = {
  REORDER_INACTIVE_STATUSES,
  REORDER_INVALID_STATUSES,
  PO_STATUS,
  PO_STATUS_LABEL,
  SPK_STATUS_LABEL,
  orderStatusLabelOf,
  SPK_ITEM_STATUS,
  SPK_ITEM_STATUS_LABEL,
  PO_WAITING_STATUSES,
  PO_EDITABLE_STATUSES,
  PO_RECEIVABLE_STATUSES,
  PO_BILLABLE_STATUSES,
  PO_CLOSABLE_STATUSES,
  PO_VOIDABLE_STATUSES,
  PO_SENDABLE_STATUSES,
  PO_ADVANCE_STATUSES,
  PO_OPEN_STATUSES,
};
