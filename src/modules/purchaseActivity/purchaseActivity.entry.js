/**
 * Pure part of the action log (no mongoose, unit tested): what an entry holds and how it reads on the screen.
 */
const {
  ACTIVITY_ACTION,
  ACTIVITY_ACTION_LABEL,
  ACTIVITY_STAGE,
  ACTIVITY_STAGE_LABEL,
} = require('./purchaseActivity.constant');

const idOf = (value) => (value && value._id ? value._id : value) || null;

/**
 * Where an approval stands on a document that goes through the approval engine: the level just filled, how many
 * levels there are and the role that filled it. `null` fields when the document has no plan (a document recorded
 * without approval).
 * @param {{approvalPlan?: Array, approvals?: Array}} doc
 * @param {number} [level] - the level (index); default: the last approval recorded
 */
const approvalMeta = (doc, level) => {
  const plan = doc.approvalPlan || [];
  const approvals = doc.approvals || [];
  const last = approvals[approvals.length - 1];
  let index = level;
  if (index === undefined || index === null) index = last ? last.level : null;
  const entry = index === null ? null : plan[index];
  const roleId = last && last.level === index ? idOf(last.role) : null;
  const role = entry && roleId ? (entry.roles || []).find((r) => String(idOf(r.role)) === String(roleId)) : null;
  return {
    level: index,
    levelName: entry ? entry.name || null : null,
    totalLevels: plan.length || null,
    roleId,
    roleName: role ? role.name : null,
  };
};

/**
 * The document of an entry to save.
 * @param {Object} data - `{ site, documentType, document, action, by, stage?, level?, levelName?, totalLevels?, roleId?,
 *   roleName?, note?, at? }`; `document` is the document itself (`_id`, `transactionNumber`)
 */
const buildEntry = ({ site, documentType, document, action, by, stage, note, at, ...approval }) => ({
  site,
  documentType,
  document: idOf(document),
  documentNumber: (document && document.transactionNumber) || '',
  action,
  stage: stage || ACTIVITY_STAGE.REQUEST,
  level: approval.level ?? null,
  levelName: approval.levelName || null,
  totalLevels: approval.totalLevels ?? null,
  roleId: approval.roleId || null,
  roleName: approval.roleName || null,
  by: idOf(by),
  at: at || new Date(),
  note: (note || '').trim(),
});

/** One sentence for the screen: "Disetujui, langkah 1 dari 2 (Chief Finance)". */
const textOf = (entry) => {
  const parts = [ACTIVITY_ACTION_LABEL[entry.action] || entry.action];
  if (
    [ACTIVITY_ACTION.APPROVE, ACTIVITY_ACTION.REJECT, ACTIVITY_ACTION.VERIFY, ACTIVITY_ACTION.RETURN].includes(
      entry.action
    ) &&
    entry.level !== null &&
    entry.level !== undefined
  ) {
    const step = entry.totalLevels ? `langkah ${entry.level + 1} dari ${entry.totalLevels}` : `langkah ${entry.level + 1}`;
    parts.push(entry.roleName ? `${step} (${entry.roleName})` : step);
  }
  return parts.join(', ');
};

/**
 * The entries as the frontend reads them, oldest first.
 * @param {Array<Object>} entries - saved entries
 * @param {Map<string, Object>} users - user id -> `{ id, name, email, title }`
 */
const viewOf = (entries, users = new Map()) =>
  [...entries]
    .sort((a, b) => new Date(a.at) - new Date(b.at) || String(a._id).localeCompare(String(b._id)))
    .map((entry) => ({
      id: String(entry._id),
      action: entry.action,
      actionLabel: ACTIVITY_ACTION_LABEL[entry.action] || entry.action,
      stage: entry.stage,
      stageLabel: ACTIVITY_STAGE_LABEL[entry.stage] || entry.stage,
      // approval steps are numbered from 1 on the screen
      step: entry.level === null || entry.level === undefined ? null : entry.level + 1,
      totalSteps: entry.totalLevels ?? null,
      stepName: entry.levelName || null,
      role: entry.roleId ? { id: String(entry.roleId), name: entry.roleName || '' } : null,
      by: entry.by ? users.get(String(entry.by)) || { id: String(entry.by), name: '' } : null,
      at: entry.at,
      note: entry.note || '',
      text: textOf(entry),
    }));

module.exports = { approvalMeta, buildEntry, textOf, viewOf };
