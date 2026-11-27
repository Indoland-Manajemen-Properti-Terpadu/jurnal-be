const engine = require('../approval/approval.engine');
const { PR_STATUS } = require('./purchaseRequest.constant');

const actorId = (actor) => actor && (actor.id || actor._id);

/** Snapshot the site's verification rule when the requester submits or resubmits an FPPBJ. */
const startVerification = (request, plan) => {
  request.requestApproval.createdBy = request.createdBy || request.requester;
  engine.submitForApproval(request.requestApproval, plan);
};

/** Approve the waiting level; only the final level releases the FPPBJ to procurement. */
const approveVerification = (request, actor, note, options) => {
  const isLast = engine.recordApproval(request.requestApproval, actor, note, options);
  if (isLast) {
    request.status = PR_STATUS.VERIFIED;
    request.verifiedAt = new Date();
    request.verifiedBy = actorId(actor);
  }
  return isLast;
};

/** Reject the waiting level and return the FPPBJ to its requester. */
const rejectVerification = (request, actor, note, options) => {
  engine.recordRejection(request.requestApproval, actor, note, options);
  request.status = PR_STATUS.RETURNED;
  request.returnNote = note;
  request.returnedAt = new Date();
  request.returnedBy = actorId(actor);
  request.verifiedAt = undefined;
  request.verifiedBy = undefined;
};

module.exports = { startVerification, approveVerification, rejectVerification };
