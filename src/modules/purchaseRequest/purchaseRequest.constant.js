/**
 * Purchase request (FPPBJ: Formulir Permintaan Pembelian Barang/Jasa).
 * DRAFT -> SUBMITTED -> (approval verification) VERIFIED | RETURNED -> IN_PROCUREMENT -> COMPLETED (accounting made the order
 * of the approved procurement).
 * RETURNED goes back to the requester to fix and submit again. CANCELLED until the orders are made.
 */
const PR_STATUS = {
  DRAFT: 'DRAFT',
  SUBMITTED: 'SUBMITTED',
  VERIFIED: 'VERIFIED',
  RETURNED: 'RETURNED',
  IN_PROCUREMENT: 'IN_PROCUREMENT',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
};

const PR_STATUS_LABEL = {
  [PR_STATUS.DRAFT]: 'Draf',
  [PR_STATUS.SUBMITTED]: 'Menunggu verifikasi',
  [PR_STATUS.VERIFIED]: 'Menunggu pengadaan',
  [PR_STATUS.RETURNED]: 'Dikembalikan',
  [PR_STATUS.IN_PROCUREMENT]: 'Dalam pengadaan',
  [PR_STATUS.COMPLETED]: 'Selesai',
  [PR_STATUS.CANCELLED]: 'Dibatalkan',
};

/** The requester can edit and submit (again) only in these statuses. */
const PR_EDITABLE_STATUSES = [PR_STATUS.DRAFT, PR_STATUS.RETURNED];

/** Can be cancelled until the orders are made. */
const PR_CANCELLABLE_STATUSES = [
  PR_STATUS.DRAFT,
  PR_STATUS.SUBMITTED,
  PR_STATUS.VERIFIED,
  PR_STATUS.RETURNED,
  PR_STATUS.IN_PROCUREMENT,
];

/** Goods or service: a request of services only becomes a work order (SPK) and is received with a BAPP. */
const ITEM_KIND = {
  GOODS: 'GOODS',
  SERVICE: 'SERVICE',
};

/** Bidding between vendors, or one vendor with a reason. */
const PROCUREMENT_ROUTE = {
  BIDDING: 'BIDDING',
  SINGLE: 'SINGLE',
};

const PROCUREMENT_ROUTE_LABEL = {
  [PROCUREMENT_ROUTE.BIDDING]: 'Bidding',
  [PROCUREMENT_ROUTE.SINGLE]: 'Vendor tunggal',
};

/** Procurement of a verified request: filled by accounting, approved through the approval rule. */
const PROCUREMENT_STATUS = {
  DRAFT: 'DRAFT',
  SUBMITTED: 'SUBMITTED',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
};

const PROCUREMENT_STATUS_LABEL = {
  [PROCUREMENT_STATUS.DRAFT]: 'Draf',
  [PROCUREMENT_STATUS.SUBMITTED]: 'Menunggu approval',
  [PROCUREMENT_STATUS.APPROVED]: 'Disetujui',
  [PROCUREMENT_STATUS.REJECTED]: 'Ditolak',
};

/** The procurement can be changed in these statuses. */
const PROCUREMENT_EDITABLE_STATUSES = [PROCUREMENT_STATUS.DRAFT, PROCUREMENT_STATUS.REJECTED];
const PROCUREMENT_REJECT_KIND = { REVISION: 'REVISION', VENDOR: 'VENDOR' };

module.exports = {
  PR_STATUS,
  PR_STATUS_LABEL,
  PR_EDITABLE_STATUSES,
  PR_CANCELLABLE_STATUSES,
  ITEM_KIND,
  PROCUREMENT_ROUTE,
  PROCUREMENT_ROUTE_LABEL,
  PROCUREMENT_STATUS,
  PROCUREMENT_STATUS_LABEL,
  PROCUREMENT_EDITABLE_STATUSES,
  PROCUREMENT_REJECT_KIND,
};
