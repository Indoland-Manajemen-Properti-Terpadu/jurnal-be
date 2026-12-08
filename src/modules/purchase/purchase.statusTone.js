/**
 * Tone of the status badge of a purchase document PDF (`purchase.pdfLayout` badge colors): in progress is `warning`,
 * done is `success`, refused or cancelled is `danger`, a draft is `neutral`. Pure.
 */
const TONE_OF = {
  DRAFT: 'neutral',
  SUBMITTED: 'warning',
  VERIFIED: 'warning',
  IN_PROCUREMENT: 'warning',
  PENDING_APPROVAL: 'warning',
  PARTIAL_RECEIVED: 'warning',
  PARTIAL_PAID: 'warning',
  UNPAID: 'warning',
  SENT: 'warning',
  WAITING_ADVANCE: 'warning',
  WAITING_RECEIPT: 'neutral',
  WAITING_BILL: 'neutral',
  UNBILLED: 'warning',
  BILLED: 'success',
  MAINTENANCE: 'neutral',
  RECEIVED: 'success',
  COMPLETED: 'success',
  POSTED: 'success',
  PAID: 'success',
  APPROVED: 'success',
  OVERDUE: 'danger',
  RETURNED: 'danger',
  REJECTED: 'danger',
  CANCELLED: 'danger',
  CLOSED: 'neutral',
  VOID: 'danger',
};

/** @returns {'warning'|'success'|'danger'|'neutral'} */
const toneOf = (status) => TONE_OF[status] || 'neutral';

module.exports = { toneOf };
