/**
 * Payment voucher (PV): the cashier pays approved payment requests of one vendor (several may be paid together).
 * New PV: DRAFT -> PENDING_APPROVAL -> APPROVED -> ISSUED -> PAID. Rejected/voided PVs release PR lines.
 * Historical DRAFT PVs predate approvals and were already issued; they remain payable.
 */
const PAYMENT_STATUS = {
  DRAFT: 'DRAFT',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVED: 'APPROVED',
  ISSUED: 'ISSUED',
  REJECTED: 'REJECTED',
  PAID: 'PAID',
  VOID: 'VOID',
};

const PAYMENT_STATUS_LABEL = {
  [PAYMENT_STATUS.DRAFT]: 'Draf',
  [PAYMENT_STATUS.PENDING_APPROVAL]: 'Menunggu persetujuan',
  [PAYMENT_STATUS.APPROVED]: 'Disetujui',
  [PAYMENT_STATUS.ISSUED]: 'Diterbitkan',
  [PAYMENT_STATUS.REJECTED]: 'Ditolak',
  [PAYMENT_STATUS.PAID]: 'Dibayar',
  [PAYMENT_STATUS.VOID]: 'Dibatalkan',
};

/** Historical DRAFT vouchers were already issued; only approval drafts are awaiting submission. */
const paymentStatusLabelOf = (voucher) =>
  voucher.status === PAYMENT_STATUS.DRAFT && !voucher.approvalRequired
    ? 'Belum dibayar'
    : PAYMENT_STATUS_LABEL[voucher.status] || voucher.status;

/** A voucher can be voided in every status but void; a paid one reverses its journal. */
const PAYMENT_VOIDABLE_STATUSES = [
  PAYMENT_STATUS.DRAFT,
  PAYMENT_STATUS.PENDING_APPROVAL,
  PAYMENT_STATUS.APPROVED,
  PAYMENT_STATUS.ISSUED,
  PAYMENT_STATUS.PAID,
];

const isPayableVoucher = (voucher) =>
  voucher.status === PAYMENT_STATUS.ISSUED || (voucher.status === PAYMENT_STATUS.DRAFT && !voucher.approvalRequired);

module.exports = { PAYMENT_STATUS, PAYMENT_STATUS_LABEL, paymentStatusLabelOf, PAYMENT_VOIDABLE_STATUSES, isPayableVoucher };
