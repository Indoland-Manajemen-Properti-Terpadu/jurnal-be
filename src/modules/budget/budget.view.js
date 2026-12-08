const { fromUnits, toUnits } = require('./budget.calc');

/** `active` is the stored status from the legacy budget screen, where it meant already approved. */
const normalizeStatus = (status) => (status === 'active' || !status ? 'APPROVED' : status);

/** Older budgets stored one account with twelve monthly amounts rather than one row per month. */
const normalizeBudget = (doc) => {
  const source = typeof doc.toObject === 'function' ? doc.toObject({ depopulate: true }) : doc;
  return {
    ...source,
    status: normalizeStatus(source.status),
    revision: source.revision || 1,
    history: source.history || [],
    lines: source.lines.flatMap((line) => {
      if (!Array.isArray(line.amounts)) return [line];
      if (line.amounts.length !== 12) throw new Error('Legacy budget has an invalid number of months');
      return line.amounts.map((amount, index) => {
        const amountUnits = toUnits(amount, 4);
        if (amountUnits === null) throw new Error('Legacy budget has an invalid amount');
        return { account: line.account, month: index + 1, amountUnits };
      });
    }),
  };
};

const mapLine = (line) => ({
  account: String(line.account),
  month: line.month,
  amount: fromUnits(line.amountUnits),
});

const idOf = (value) => String((value && (value._id || value.id)) || value || '');
const dateString = (value) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : '';
};
const nameOf = (actorNames, actor) => actorNames?.get(idOf(actor)) || '';

/** Attach actual role holders only to the level currently awaiting a decision. */
const withCurrentApproverNames = (pendingApprovers, users) => {
  if (!pendingApprovers.length) return pendingApprovers;
  const openRoles = new Set(pendingApprovers[0].roles.filter((role) => !role.approved).map((role) => role.id));
  const assignees = [
    ...new Set(
      users
        .filter((user) => (user.accessRole || []).some((role) => openRoles.has(idOf(role))))
        .map((user) => user.name)
        .filter(Boolean)
    ),
  ];
  return [{ ...pendingApprovers[0], assignees }, ...pendingApprovers.slice(1)];
};

const eventView = (event, index, actorNames) => ({
  id: `${event.type.toLowerCase()}-${index}-${new Date(event.at).getTime()}`,
  type: event.type,
  at: dateString(event.at),
  actorName: nameOf(actorNames, event.actor || event.by),
  levelName: event.levelName || '',
  roleName: event.roleName || '',
  revision: event.revision,
  note: event.note || '',
});

/** Approval events are append-only for new budgets; old active documents get only factual timestamp fallbacks. */
const approvalEventsFor = (doc, actorNames) => {
  const activity = doc.activity || [];
  if (activity.length) return activity.map((event, index) => eventView(event, index, actorNames));

  const events = [];
  if (doc.submittedAt) {
    events.push({
      type: 'SUBMITTED',
      at: doc.submittedAt,
      actor: doc.submittedBy || doc.createdBy,
      note: doc.note || '',
    });
  } else if (normalizeStatus(doc.status) === 'APPROVED' && doc.createdAt) {
    events.push({ type: 'CREATED', at: doc.createdAt, actor: doc.createdBy, note: '' });
  }

  (doc.approvals || []).forEach((approval) => {
    const level = (doc.approvalPlan || [])[approval.level];
    events.push({
      type: 'APPROVED',
      at: approval.at,
      actor: approval.by,
      levelName: level?.name || '',
      roleName: level?.roles?.find((role) => idOf(role.role) === idOf(approval.role))?.name || '',
      note: approval.note || '',
    });
  });

  const approvedAt = doc.approvedVersion?.approvedAt || doc.updatedAt || doc.createdAt;
  if (normalizeStatus(doc.status) === 'APPROVED' && !(doc.approvals || []).length && approvedAt) {
    events.push({
      type: 'APPROVED',
      at: approvedAt,
      actor: doc.updatedBy || doc.createdBy,
      note: '',
    });
  }

  if (doc.rejectedAt) {
    events.push({
      type: 'REJECTED',
      at: doc.rejectedAt,
      actor: doc.rejectedBy,
      note: doc.rejectionReason || '',
    });
  }

  return events
    .sort((left, right) => new Date(left.at).getTime() - new Date(right.at).getTime())
    .map((event, index) => eventView(event, index, actorNames));
};

/** Lean queries do not apply Mongoose defaults to documents created before `history` existed. */
const toView = (raw, { actorNames = new Map() } = {}) => {
  const doc = normalizeBudget(raw);
  return {
    id: String(doc._id),
    year: doc.year,
    name: doc.name,
    note: doc.note || '',
    status: doc.status,
    approvedVersion:
      doc.approvedVersion && doc.approvedVersion.revision
        ? {
            ...doc.approvedVersion,
            lines: doc.approvedVersion.lines.map(mapLine),
          }
        : null,
    approvalStage: doc.approvalStage,
    approvalPlan: doc.approvalPlan || [],
    approvals: (doc.approvals || []).map((approval) => ({
      ...approval,
      role: idOf(approval.role),
      by: idOf(approval.by),
      byName: nameOf(actorNames, approval.by),
    })),
    submittedAt: doc.submittedAt,
    submittedBy: doc.submittedBy ? idOf(doc.submittedBy) : null,
    approvalEvents: approvalEventsFor(doc, actorNames),
    rejectionReason: doc.rejectionReason || '',
    revision: doc.revision,
    lines: doc.lines.map(mapLine),
    history: (doc.history || []).map((entry) => ({
      revision: entry.revision,
      name: entry.name,
      changedAt: entry.changedAt,
      changedBy: String(entry.changedBy),
      changedByName: nameOf(actorNames, entry.changedBy),
      note: entry.note,
      wasApproved: entry.wasApproved !== false,
      lines: entry.lines.map(mapLine),
    })),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
};

module.exports = { normalizeBudget, normalizeStatus, approvalEventsFor, toView, withCurrentApproverNames };
