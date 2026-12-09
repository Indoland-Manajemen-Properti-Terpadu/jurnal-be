const APPROVAL_EVENT = { SUBMITTED: 'submitted', REJECTED: 'rejected', APPROVED: 'approved', RETURNED: 'returned' };

/**
 * What a save did to the approval state of a document.
 * @param {{stageModified: boolean, rejectedModified: boolean, approvalStage: ?number, approvals: Array}} state
 * @returns {?string} an APPROVAL_EVENT, or null when approval did not change
 */
const approvalEvent = ({ stageModified, rejectedModified, approvalStage, approvals = [] }) => {
  const waiting = approvalStage !== null && approvalStage !== undefined;
  if (waiting && stageModified) return APPROVAL_EVENT.SUBMITTED; // submitted, or moved to the next level
  if (!waiting && rejectedModified) return APPROVAL_EVENT.REJECTED;
  if (!waiting && stageModified && approvals.length > 0) return APPROVAL_EVENT.APPROVED;
  return null;
};

module.exports = { APPROVAL_EVENT, approvalEvent };
