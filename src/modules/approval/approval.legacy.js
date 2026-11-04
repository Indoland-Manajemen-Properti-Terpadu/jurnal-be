/**
 * Convert the approval state of a document made before the approval rules existed. Pure function.
 *
 * Old documents kept `approvalFlow` (level names such as `PR`, `PO`, `PAYMENT`, `HIGH`), `approvalStage` (a level
 * name) and `approvals` with the level name. They are given a plan from the site's rule: every old level takes the
 * first level of the rule, and `HIGH` takes the second level when the rule has one. A document that is waiting
 * keeps waiting at the same level, with the approvals it already has.
 * @param {Object} legacy - the stored document: `{ status, approvalFlow, approvalStage, approvals }`
 * @param {Array<{name: string, mode: string, roles: Array<{id, name}>}>} levels - the levels of the rule, with role names
 * @returns {{set: Object, unset: Array<string>}} what to write to the stored document
 */
const convertLegacyApproval = (legacy, levels) => {
  const flow = Array.isArray(legacy.approvalFlow) ? legacy.approvalFlow : [];
  const base = levels[0];
  const high = levels[1] || base;

  const plan = base
    ? flow.map((name) => {
        const level = name === 'HIGH' ? high : base;
        return {
          name: level.name,
          mode: level.mode,
          roles: level.roles.map((r) => ({ role: r.id, name: r.name })),
        };
      })
    : [];

  const stage = typeof legacy.approvalStage === 'string' ? flow.indexOf(legacy.approvalStage) : -1;
  const waiting = legacy.status === 'PENDING_APPROVAL' && stage >= 0 && plan.length > 0;

  const approvals = (legacy.approvals || []).map((approval) => {
    const level = Math.max(flow.indexOf(approval.level), 0);
    return {
      level,
      role: (plan[level] && plan[level].roles[0] && plan[level].roles[0].role) || null,
      by: approval.by,
      at: approval.at,
      note: approval.note,
    };
  });

  return {
    set: { approvalPlan: plan, approvalStage: waiting ? stage : null, approvals },
    unset: ['approvalFlow'],
  };
};

module.exports = { convertLegacyApproval };
