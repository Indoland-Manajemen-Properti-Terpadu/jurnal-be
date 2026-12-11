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
  [GR_STATUS.POSTED]: 'Belum difaktur',
  [GR_STATUS.VOID]: 'Dibatalkan',
};

/** Unified display status for FPB/BAPP: once POSTED, it is either UNBILLED or BILLED. */
const GR_DISPLAY_STATUS = {
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  REJECTED: 'REJECTED',
  UNBILLED: 'UNBILLED',
  BILLED: 'BILLED',
  VOID: 'VOID',
};

const GR_DISPLAY_STATUS_LABEL = {
  [GR_DISPLAY_STATUS.PENDING_APPROVAL]: 'Menunggu approval',
  [GR_DISPLAY_STATUS.REJECTED]: 'Ditolak',
  [GR_DISPLAY_STATUS.UNBILLED]: 'Belum difaktur',
  [GR_DISPLAY_STATUS.BILLED]: 'Sudah difaktur',
  [GR_DISPLAY_STATUS.VOID]: 'Dibatalkan',
};

/** Indonesian status aliases accepted by the list query filter. */
const GR_STATUS_FILTER_ALIASES = {
  draf: GR_DISPLAY_STATUS.PENDING_APPROVAL,
  ditolak: GR_DISPLAY_STATUS.REJECTED,
  belum_difaktur: GR_DISPLAY_STATUS.UNBILLED,
  sudah_difaktur: GR_DISPLAY_STATUS.BILLED,
  dibatalkan: GR_DISPLAY_STATUS.VOID,
};

const GR_KIND = {
  GOODS: 'GOODS',
  SERVICE: 'SERVICE',
};

const GR_KIND_LABEL = {
  [GR_KIND.GOODS]: 'FPB',
  [GR_KIND.SERVICE]: 'BAPP',
};

module.exports = {
  GR_STATUS,
  GR_STATUS_LABEL,
  GR_DISPLAY_STATUS,
  GR_DISPLAY_STATUS_LABEL,
  GR_STATUS_FILTER_ALIASES,
  GR_KIND,
  GR_KIND_LABEL,
};
