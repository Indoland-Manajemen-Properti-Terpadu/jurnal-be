const PR_STATUS = {
  DRAFT: 'DRAFT',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  VENDOR_SELECTED: 'VENDOR_SELECTED',
  CONVERTED: 'CONVERTED',
  CANCELLED: 'CANCELLED',
};

/**
 * `WITH_QUOTATION`: vendor quotations are collected after approval and one is chosen before the PO.
 * `DIRECT`: the PO is made straight from the approved PR (no quotation).
 */
const PROCUREMENT_MODE = {
  WITH_QUOTATION: 'WITH_QUOTATION',
  DIRECT: 'DIRECT',
};

/** A PR can be edited and sent (again) to approval only in these statuses. */
const PR_EDITABLE_STATUSES = [PR_STATUS.DRAFT, PR_STATUS.REJECTED];

/** A PR can be cancelled until it became a PO. */
const PR_CANCELLABLE_STATUSES = [
  PR_STATUS.DRAFT,
  PR_STATUS.PENDING_APPROVAL,
  PR_STATUS.APPROVED,
  PR_STATUS.REJECTED,
  PR_STATUS.VENDOR_SELECTED,
];

module.exports = { PR_STATUS, PROCUREMENT_MODE, PR_EDITABLE_STATUSES, PR_CANCELLABLE_STATUSES };
