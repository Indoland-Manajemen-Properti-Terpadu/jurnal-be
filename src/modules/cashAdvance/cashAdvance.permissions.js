const { MENU } = require('../../constant/roles');
const { isUnrestricted, rightsOf } = require('../../utils/permissionRights');

const idOf = (value) => (value && value._id ? value._id : value) || null;

/**
 * Resolve approval actions for a Cash Advance without widening a requester's scope to other documents.
 * @param {Object} advance - Cash Advance document or populated DTO.
 * @param {Object} actor - Authenticated request actor.
 * @returns {{ canVerify: boolean, canReturn: boolean }}
 */
const verificationPermissions = (advance, actor = {}) => {
  const rights = rightsOf(actor);
  const actorId = idOf(actor._id || actor.id);
  const requesterId = idOf(advance.requester);
  const isRequester = Boolean(actorId && requesterId && String(actorId) === String(requesterId));
  const canApproveAny = isUnrestricted(actor) || Boolean(rights[MENU.CASH_ADVANCE_APPROVAL]?.update);
  const canApproveOwn = isRequester && (isUnrestricted(actor) || Boolean(rights[MENU.CASH_ADVANCE]?.update));

  return {
    canVerify: canApproveAny || canApproveOwn,
    canReturn: canApproveAny && !isRequester,
  };
};

module.exports = { verificationPermissions };
