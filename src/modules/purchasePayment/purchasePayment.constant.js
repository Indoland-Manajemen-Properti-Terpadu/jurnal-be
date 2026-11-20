/**
 * Payment voucher (PV): the cashier pays approved payment requests of one vendor (several may be paid together).
 * DRAFT (issued, the requests are PROCESSED) -> PAID (journal posted). VOID: the requests are ready again.
 */
const PAYMENT_STATUS = {
  DRAFT: 'DRAFT',
  PAID: 'PAID',
  VOID: 'VOID',
};

const PAYMENT_STATUS_LABEL = {
  [PAYMENT_STATUS.DRAFT]: 'Belum dibayar',
  [PAYMENT_STATUS.PAID]: 'Dibayar',
  [PAYMENT_STATUS.VOID]: 'Dibatalkan',
};

/** A voucher can be voided in every status but void; a paid one reverses its journal. */
const PAYMENT_VOIDABLE_STATUSES = [PAYMENT_STATUS.DRAFT, PAYMENT_STATUS.PAID];

module.exports = { PAYMENT_STATUS, PAYMENT_STATUS_LABEL, PAYMENT_VOIDABLE_STATUSES };
