const { PurchaseActivity } = require('./purchaseActivity.model');
const { buildEntry, viewOf, approvalMeta } = require('./purchaseActivity.entry');
const { usersOf } = require('../purchase/purchase.refs');
const engine = require('../approval/approval.engine');

const idOf = (value) => (value && value._id ? value._id : value) || null;

/**
 * Write one entry of the action log. Called by the services right after they save the document, inside their
 * transaction when they have one.
 * @param {Object} data - see `buildEntry`; `actor` is the user (or its id)
 * @param {Object} [options] - `{ session }`
 */
const record = async ({ actor, ...data }, { session } = {}) => {
  const entry = buildEntry({ ...data, by: actor && (actor.id || actor._id || actor) });
  await PurchaseActivity.create([entry], session ? { session } : {});
  return entry;
};

/** `record` for an approval or rejection: adds the level, the number of levels and the role from the document. */
const recordApproval = ({ approval, ...data }, options) =>
  record({ ...approvalMeta(approval || data.document, data.level), ...data }, options);

/**
 * What a rejection is about, taken BEFORE the engine records it (the rejection clears the approvals): the level that waits
 * and the role the rejecting user acts for.
 */
const rejectionMeta = (doc, actor) => {
  const role = engine.openRoleFor(doc, actor);
  const meta = approvalMeta({ ...doc.toObject(), approvals: [] }, doc.approvalStage);
  return role ? { ...meta, roleId: role.role, roleName: role.name } : meta;
};

/** The log of one document as the frontend reads it, oldest first. */
const listFor = async (site, documentType, documentId) => {
  const entries = await PurchaseActivity.find({ site, documentType, document: documentId }).lean();
  const users = await usersOf(entries.map((e) => idOf(e.by)));
  return viewOf(entries, users);
};

module.exports = { record, recordApproval, rejectionMeta, listFor };
