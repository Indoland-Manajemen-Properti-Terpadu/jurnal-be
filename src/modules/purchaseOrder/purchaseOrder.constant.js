const PO_STATUS = {
  DRAFT: 'DRAFT',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  PARTIAL_RECEIVED: 'PARTIAL_RECEIVED',
  RECEIVED: 'RECEIVED',
  CLOSED: 'CLOSED',
  VOID: 'VOID',
};

/** A PO can be edited and sent (again) to approval only in these statuses. */
const PO_EDITABLE_STATUSES = [PO_STATUS.DRAFT, PO_STATUS.REJECTED];

/** Goods or services can be received against a PO in these statuses. */
const PO_RECEIVABLE_STATUSES = [PO_STATUS.APPROVED, PO_STATUS.PARTIAL_RECEIVED];

/** A PO that is approved and not closed or void can be billed. */
const PO_BILLABLE_STATUSES = [PO_STATUS.APPROVED, PO_STATUS.PARTIAL_RECEIVED, PO_STATUS.RECEIVED, PO_STATUS.CLOSED];

/** A PO can be closed (nothing more will be received) in these statuses. */
const PO_CLOSABLE_STATUSES = [PO_STATUS.APPROVED, PO_STATUS.PARTIAL_RECEIVED, PO_STATUS.RECEIVED];

/** A PO can be voided until goods or a bill exist for it (checked by the service). */
const PO_VOIDABLE_STATUSES = [
  PO_STATUS.DRAFT,
  PO_STATUS.PENDING_APPROVAL,
  PO_STATUS.APPROVED,
  PO_STATUS.REJECTED,
  PO_STATUS.PARTIAL_RECEIVED,
  PO_STATUS.RECEIVED,
  PO_STATUS.CLOSED,
];

module.exports = {
  PO_STATUS,
  PO_EDITABLE_STATUSES,
  PO_RECEIVABLE_STATUSES,
  PO_BILLABLE_STATUSES,
  PO_CLOSABLE_STATUSES,
  PO_VOIDABLE_STATUSES,
};
