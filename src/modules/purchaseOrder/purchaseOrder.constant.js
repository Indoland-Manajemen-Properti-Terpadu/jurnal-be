/**
 * Purchase order (PO) or work order (SPK, every item a service). Made from an approved procurement.
 * DRAFT -> (sent to the vendor) SENT -> PARTIAL_RECEIVED -> RECEIVED -> COMPLETED (fully billed and paid).
 * MAINTENANCE: fully billed and paid except the retention, which is held until the maintenance period is over and
 * released (then COMPLETED).
 * CLOSED: what is left is not awaited any more. VOID: cancelled.
 * After DRAFT the status follows the receipts, bills and payments (`deriveOrderStatus`).
 */
const PO_STATUS = {
  DRAFT: 'DRAFT',
  SENT: 'SENT',
  PARTIAL_RECEIVED: 'PARTIAL_RECEIVED',
  RECEIVED: 'RECEIVED',
  MAINTENANCE: 'MAINTENANCE',
  COMPLETED: 'COMPLETED',
  CLOSED: 'CLOSED',
  VOID: 'VOID',
};

const PO_STATUS_LABEL = {
  [PO_STATUS.DRAFT]: 'Draf',
  [PO_STATUS.SENT]: 'Dikirim ke vendor',
  [PO_STATUS.PARTIAL_RECEIVED]: 'Diterima sebagian',
  [PO_STATUS.RECEIVED]: 'Diterima penuh',
  [PO_STATUS.MAINTENANCE]: 'Masa pemeliharaan',
  [PO_STATUS.COMPLETED]: 'Selesai',
  [PO_STATUS.CLOSED]: 'Ditutup',
  [PO_STATUS.VOID]: 'Dibatalkan',
};

/** A PO can be edited (date, warehouse, notes) only before it is sent. */
const PO_EDITABLE_STATUSES = [PO_STATUS.DRAFT];

/** Goods or services can be received against a PO in these statuses. */
const PO_RECEIVABLE_STATUSES = [PO_STATUS.SENT, PO_STATUS.PARTIAL_RECEIVED];

/** A sent PO that is not void can be billed (a closed PO still for what was received). */
const PO_BILLABLE_STATUSES = [
  PO_STATUS.SENT,
  PO_STATUS.PARTIAL_RECEIVED,
  PO_STATUS.RECEIVED,
  PO_STATUS.MAINTENANCE,
  PO_STATUS.COMPLETED,
  PO_STATUS.CLOSED,
];

/** A PO can be closed (nothing more is awaited) in these statuses. */
const PO_CLOSABLE_STATUSES = [PO_STATUS.SENT, PO_STATUS.PARTIAL_RECEIVED, PO_STATUS.RECEIVED];

/** A PO can be voided until something was received, billed or paid for it (checked by the service). */
const PO_VOIDABLE_STATUSES = [PO_STATUS.DRAFT, PO_STATUS.SENT];

/** Statuses the service derives again after a receipt, bill or payment changes. */
const PO_OPEN_STATUSES = [
  PO_STATUS.SENT,
  PO_STATUS.PARTIAL_RECEIVED,
  PO_STATUS.RECEIVED,
  PO_STATUS.MAINTENANCE,
  PO_STATUS.COMPLETED,
];

module.exports = {
  PO_STATUS,
  PO_STATUS_LABEL,
  PO_EDITABLE_STATUSES,
  PO_RECEIVABLE_STATUSES,
  PO_BILLABLE_STATUSES,
  PO_CLOSABLE_STATUSES,
  PO_VOIDABLE_STATUSES,
  PO_OPEN_STATUSES,
};
