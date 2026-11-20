/**
 * Receipt of a purchase order: goods receipt (FPB, `GOODS`) by the warehouse, or service acceptance (BAPP,
 * `SERVICE`) by the service PIC for a work order (SPK).
 * A FPB is POSTED when it is made (its accrual journal is posted at once). A BAPP waits for approval
 * (PENDING_APPROVAL) and is POSTED with its journal after the last approval; a rejected BAPP (REJECTED) goes back
 * to the PIC to fix and submit again. VOID: cancelled.
 */
const GR_STATUS = {
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  REJECTED: 'REJECTED',
  POSTED: 'POSTED',
  VOID: 'VOID',
};

const GR_STATUS_LABEL = {
  [GR_STATUS.PENDING_APPROVAL]: 'Menunggu approval',
  [GR_STATUS.REJECTED]: 'Ditolak',
  [GR_STATUS.POSTED]: 'Dikonfirmasi',
  [GR_STATUS.VOID]: 'Dibatalkan',
};

const GR_KIND = {
  GOODS: 'GOODS',
  SERVICE: 'SERVICE',
};

const GR_KIND_LABEL = {
  [GR_KIND.GOODS]: 'FPB',
  [GR_KIND.SERVICE]: 'BAPP',
};

module.exports = { GR_STATUS, GR_STATUS_LABEL, GR_KIND, GR_KIND_LABEL };
