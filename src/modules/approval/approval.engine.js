const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { isUnrestricted } = require('../../utils/permissionRights');
const { APPROVAL_MODE } = require('./approval.catalog');

/**
 * Approval engine. Pure functions over a document with these fields (see `approvalFields`):
 *   approvalPlan   levels copied from the rule when the document was submitted: `{ name, mode, roles: [{ role, name }] }`
 *   approvalStage  index of the level that waits for approval, null when nothing waits
 *   approvals      `{ level, role, by, at, note }`: one entry per role that approved a level
 * A level is done when one of its roles approved (ANY) or when every one of its roles approved (ALL); the
 * document is approved when its last level is done. Nothing here saves or changes the document `status`.
 */

const idOf = (value) => String((value && (value._id || value.id)) || value);
const sameUser = (a, b) => !!a && !!b && idOf(a) === idOf(b);

/** Ids of the access roles of the actor. */
const roleIdsOf = (actor) => new Set((actor.accessRole || []).filter(Boolean).map(idOf));

/** The rule's levels that apply to a document of this amount, as the plan the document keeps. */
const buildPlan = (levels, amount = 0) =>
  levels
    .filter((level) => (level.minAmount || 0) <= amount)
    .map((level) => ({
      name: level.name || '',
      mode: level.mode || APPROVAL_MODE.ANY,
      roles: level.roles.map((role) => ({ role: role.id || role._id || role.role, name: role.name || '' })),
    }));

/**
 * Send a document to approval: keep the plan, wait for its first level and clear an earlier rejection.
 * @throws {Error} when the plan has no level
 */
const submitForApproval = (doc, plan) => {
  if (!plan || plan.length === 0) throw new Error('Alur persetujuan tidak punya tingkat');
  /* eslint-disable no-param-reassign */
  doc.approvalPlan = plan;
  doc.approvalStage = 0;
  doc.approvals = [];
  doc.submittedAt = new Date();
  doc.rejectedAt = undefined;
  doc.rejectedBy = undefined;
  doc.rejectionReason = undefined;
  /* eslint-enable no-param-reassign */
};

const approvalsOfLevel = (doc, index) => (doc.approvals || []).filter((a) => a.level === index);

/** Whether the level at `index` has all the approvals its mode needs. */
const isLevelDone = (doc, index) => {
  const level = doc.approvalPlan[index];
  const approved = new Set(approvalsOfLevel(doc, index).map((a) => idOf(a.role)));
  if (level.mode === APPROVAL_MODE.ALL) return level.roles.every((r) => approved.has(idOf(r.role)));
  return approved.size > 0;
};

/**
 * The role of the waiting level that the actor would approve for: a role of the level that has not approved yet
 * and that the actor holds. Super Admin may fill any open role. `null` when the actor cannot approve here.
 */
const openRoleFor = (doc, actor) => {
  if (doc.approvalStage === null || doc.approvalStage === undefined) return null;
  const level = doc.approvalPlan[doc.approvalStage];
  if (!level || actor.isApiToken) return null;
  const filled = new Set(approvalsOfLevel(doc, doc.approvalStage).map((a) => idOf(a.role)));
  const open = level.roles.filter((r) => !filled.has(idOf(r.role)));
  // in ANY mode a level with an approval is done, so an open role only exists while nobody approved it
  if (isUnrestricted(actor)) return open.length > 0 ? open[0] : null;
  const held = roleIdsOf(actor);
  return open.find((r) => held.has(idOf(r.role))) || null;
};

/**
 * Separation of duties: the person who made a document may not be the one who completes the next control step
 * (verifying a bill, paying a voucher, posting a return). Does nothing when the control is switched off.
 * @param {boolean} [segregation=true] - Settings > General `purchaseSegregationOfDuties`
 * @throws {ApiError} 403
 */
const assertDifferentUser = (createdBy, actor, message, segregation = true) => {
  if (segregation && sameUser(createdBy, actor)) throw new ApiError(httpStatus.FORBIDDEN, message);
};

const namesOf = (level) =>
  level.roles
    .map((r) => r.name)
    .filter(Boolean)
    .join(' atau ');

/**
 * The actor must hold an open role of the waiting level. With separation of duties on, the actor must also not
 * be the person who made the document and must not have approved another role of it already.
 * @param {Object} [options]
 * @param {boolean} [options.segregation=true] - Settings > General `purchaseSegregationOfDuties`; the services pass
 *   the setting, and the safe default is to enforce it
 * @returns {{index: number, level: Object, role: Object}} the level and the role the actor approves for
 * @throws {ApiError} 400 when nothing waits, 403 when the actor cannot decide
 */
const assertCanDecide = (doc, actor, { segregation = true } = {}) => {
  if (doc.approvalStage === null || doc.approvalStage === undefined) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Dokumen tidak sedang menunggu persetujuan');
  }
  const index = doc.approvalStage;
  const level = doc.approvalPlan[index];
  const role = openRoleFor(doc, actor);
  if (!role) {
    throw new ApiError(
      httpStatus.FORBIDDEN,
      `Dokumen ini sedang menunggu persetujuan ${namesOf(level) || 'role yang ditentukan'}`
    );
  }
  if (segregation) {
    if (sameUser(doc.createdBy, actor)) {
      throw new ApiError(httpStatus.FORBIDDEN, 'Tidak bisa menyetujui atau menolak dokumen yang dibuat sendiri');
    }
    if ((doc.approvals || []).some((a) => sameUser(a.by, actor))) {
      throw new ApiError(httpStatus.FORBIDDEN, 'Setiap persetujuan harus oleh orang yang berbeda');
    }
  }
  return { index, level, role };
};

/** Same as `assertCanDecide`, as a yes or no (for buttons). */
const canDecide = (doc, actor, options) => {
  try {
    assertCanDecide(doc, actor, options);
    return true;
  } catch (error) {
    return false;
  }
};

/**
 * Record the actor's approval for an open role of the waiting level; when the level is done the next level waits.
 * Does not save.
 * @returns {boolean} true when it was the last level (the document is fully approved)
 */
const recordApproval = (doc, actor, note, options) => {
  const { index, role } = assertCanDecide(doc, actor, options);
  doc.approvals.push({ level: index, role: role.role, by: actor._id || actor.id, at: new Date(), note });
  if (!isLevelDone(doc, index)) return false;
  const next = index + 1;
  // eslint-disable-next-line no-param-reassign
  doc.approvalStage = next < doc.approvalPlan.length ? next : null;
  return doc.approvalStage === null;
};

/**
 * Record a rejection: the document stops waiting and goes back to its maker with the reason. Does not save and
 * does not change `status`.
 */
const recordRejection = (doc, actor, reason, options) => {
  assertCanDecide(doc, actor, options);
  /* eslint-disable no-param-reassign */
  doc.approvalStage = null;
  doc.approvals = [];
  doc.rejectedAt = new Date();
  doc.rejectedBy = actor._id || actor.id;
  doc.rejectionReason = reason;
  /* eslint-enable no-param-reassign */
};

/**
 * What the frontend shows for a submitted document: the levels that still wait, each with its roles and whether
 * they approved already, and whether this actor can decide now.
 * @returns {{pendingApprovers: Array, canDecide: boolean}}
 */
const approvalView = (doc, actor, options) => {
  const plan = doc.approvalPlan || [];
  const from = doc.approvalStage === null || doc.approvalStage === undefined ? plan.length : doc.approvalStage;
  const pendingApprovers = plan.slice(from).map((level, offset) => {
    const index = from + offset;
    const approved = new Set(approvalsOfLevel(doc, index).map((a) => idOf(a.role)));
    return {
      level: index,
      name: level.name,
      mode: level.mode,
      roles: level.roles.map((r) => ({ id: idOf(r.role), name: r.name, approved: approved.has(idOf(r.role)) })),
    };
  });
  return { pendingApprovers, canDecide: actor ? canDecide(doc, actor, options) : false };
};

module.exports = {
  buildPlan,
  submitForApproval,
  isLevelDone,
  openRoleFor,
  assertCanDecide,
  canDecide,
  recordApproval,
  recordRejection,
  approvalView,
  assertDifferentUser,
  sameUser,
};
