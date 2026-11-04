const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { ACCESS_METHOD } = require('../../constant/roles');
const { APPROVAL_DOC, APPROVAL_FLOWS, APPROVAL_LABEL, APPROVAL_MENU } = require('./purchase.constant');

/** Whether the user has `method` on `menuId` (super admin always has). */
const hasRight = (user, menuId, method) =>
  user.role === 'superadmin' ||
  (user.mergedPermissions || []).some((e) => e.menu && e.menu.menuId === menuId && e[method] === true);

const sameUser = (a, b) => !!a && !!b && String(a._id || a.id || a) === String(b._id || b.id || b);

/**
 * Separation of duties: the person who made a document may not be the one who completes the next control step
 * (verifying a bill, paying a voucher, posting a return). Does nothing when the control is switched off.
 * @param {boolean} [segregation=true] - Settings > General `purchaseSegregationOfDuties`
 * @throws {ApiError} 403
 */
const assertDifferentUser = (createdBy, actor, message, segregation = true) => {
  if (segregation && sameUser(createdBy, actor)) throw new ApiError(httpStatus.FORBIDDEN, message);
};

/**
 * Send a document to approval: copies the flow, waits for its first level and clears an earlier rejection.
 * Does not save and does not change `status` (the caller sets its own PENDING_APPROVAL status).
 * @param {Document} doc
 * @param {string} docType - one of `APPROVAL_DOC`
 * @param {Object} [options]
 * @param {number} [options.amount] - amount of the document
 * @param {number} [options.highValueLimit] - amount from which the high-value level is added (0: never)
 */
const submitForApproval = (doc, docType, { amount = 0, highValueLimit = 0 } = {}) => {
  const { [docType]: base } = APPROVAL_FLOWS;
  // a document of a high amount also needs the high-value level, after its own
  const flow = highValueLimit > 0 && amount >= highValueLimit ? [...base, APPROVAL_DOC.HIGH] : base;
  /* eslint-disable no-param-reassign */
  doc.approvalFlow = flow;
  [doc.approvalStage] = flow;
  doc.approvals = [];
  doc.submittedAt = new Date();
  doc.rejectedAt = undefined;
  doc.rejectedBy = undefined;
  doc.rejectionReason = undefined;
  /* eslint-enable no-param-reassign */
};

/** Level a submitted document is waiting for. */
const approvalStageOf = (doc, docType) => doc.approvalStage || (doc.approvalFlow && doc.approvalFlow[0]) || docType;

/**
 * The actor must hold the permission of the waiting level. With separation of duties on, the actor must also
 * not be the person who made the document and must not have approved an earlier level of it.
 * @param {Object} [options]
 * @param {boolean} [options.segregation=true] - Settings > General `purchaseSegregationOfDuties`; the services pass
 *   the setting, and the safe default is to enforce it
 * @returns {string} the level the actor approves or rejects
 */
const assertCanDecide = (doc, docType, actor, { segregation = true } = {}) => {
  const level = approvalStageOf(doc, docType);
  if (!hasRight(actor, APPROVAL_MENU[level], ACCESS_METHOD.UPDATE)) {
    throw new ApiError(httpStatus.FORBIDDEN, `Dokumen ini sedang menunggu ${APPROVAL_LABEL[level]}`);
  }
  if (!segregation) return level;
  if (sameUser(doc.createdBy, actor)) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Tidak bisa menyetujui atau menolak dokumen yang dibuat sendiri');
  }
  if ((doc.approvals || []).some((a) => sameUser(a.by, actor))) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Setiap tahap persetujuan harus oleh orang yang berbeda');
  }
  return level;
};

/**
 * Record the actor's approval of the waiting level and move to the next level. Does not save.
 * @returns {boolean} true when it was the last level (the document is fully approved)
 */
const recordApproval = (doc, docType, actor, note, options) => {
  const level = assertCanDecide(doc, docType, actor, options);
  doc.approvals.push({ level, by: actor._id || actor.id, at: new Date(), note });
  const flow = doc.approvalFlow && doc.approvalFlow.length > 0 ? doc.approvalFlow : APPROVAL_FLOWS[docType];
  const next = flow[flow.indexOf(level) + 1] || null;
  // eslint-disable-next-line no-param-reassign
  doc.approvalStage = next;
  return next === null;
};

/**
 * Record a rejection: the document stops waiting and goes back to its maker with the reason. Does not save
 * and does not change `status`.
 */
const recordRejection = (doc, docType, actor, reason, options) => {
  assertCanDecide(doc, docType, actor, options);
  /* eslint-disable no-param-reassign */
  doc.approvalStage = null;
  doc.approvals = [];
  doc.rejectedAt = new Date();
  doc.rejectedBy = actor._id || actor.id;
  doc.rejectionReason = reason;
  /* eslint-enable no-param-reassign */
};

module.exports = {
  hasRight,
  sameUser,
  assertDifferentUser,
  submitForApproval,
  approvalStageOf,
  assertCanDecide,
  recordApproval,
  recordRejection,
};
