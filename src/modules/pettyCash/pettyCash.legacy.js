/**
 * Convert the approval state of petty cash documents made before the approval rules existed. Pure functions.
 *
 * Counts and reimbursements kept `approvalFlow` (level names `BM`, `CF` or `FINANCE`), `approvalStage` (a level name)
 * and `approvals` with the level name. Each old level takes the level at the same position of the site's rule (the
 * last level of the rule when the rule has fewer), so a document that is waiting keeps waiting at the same level.
 * Vouchers and cash advances waiting for approval had a single Finance step: they wait at the first level.
 */

/** @typedef {{name: string, mode: string, roles: Array<{id: *, name: string}>}} RuleLevel */

const toPlanLevel = (level) => ({
  name: level.name,
  mode: level.mode,
  roles: level.roles.map((r) => ({ role: r.id, name: r.name })),
});

/**
 * A count or reimbursement with the old `approvalFlow`.
 * @param {Object} legacy - the stored document: `{ status, approvalFlow, approvalStage, approvals }`
 * @param {RuleLevel[]} levels - the levels of the rule, with role names
 * @returns {{set: Object, unset: Array<string>}} what to write to the stored document
 */
const convertLegacyFlow = (legacy, levels) => {
  // documents submitted before the flow was stored follow Building Manager then Chief Finance
  const flow = Array.isArray(legacy.approvalFlow) && legacy.approvalFlow.length > 0 ? legacy.approvalFlow : ['BM', 'CF'];
  const levelAt = (index) => levels[Math.min(index, levels.length - 1)];
  const plan = levels.length > 0 ? flow.map((name, index) => toPlanLevel(levelAt(index))) : [];

  const stage = typeof legacy.approvalStage === 'string' ? flow.indexOf(legacy.approvalStage) : -1;
  const waiting = legacy.status === 'SUBMITTED' && stage >= 0 && plan.length > 0;

  const approvals = (legacy.approvals || []).map((approval) => {
    const level = Math.max(flow.indexOf(approval.level), 0);
    return {
      level,
      role: (plan[level] && plan[level].roles[0] && plan[level].roles[0].role) || null,
      by: approval.by,
      at: approval.at,
    };
  });

  return {
    set: { approvalPlan: plan, approvalStage: waiting ? stage : null, approvals },
    unset: ['approvalFlow'],
  };
};

/**
 * A voucher, advance request or advance settlement that waits for its single approval step: it waits at the first
 * level of the rule. `null` when the rule has no level.
 * @param {RuleLevel[]} levels
 * @returns {{plan: Array, stage: number}|null}
 */
const convertWaiting = (levels) => (levels.length > 0 ? { plan: [toPlanLevel(levels[0])], stage: 0 } : null);

module.exports = { convertLegacyFlow, convertWaiting };
