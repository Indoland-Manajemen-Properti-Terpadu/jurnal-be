const engine = require('../approval/approval.engine');

const idOf = (value) => String((value && (value._id || value.id)) || value);

/** Match the per-fund separation rules enforced when an approval is recorded. */
const canDecide = (doc, actor, fund, excluded = []) => {
  if (!actor || !engine.canDecide(doc, actor, { segregation: false })) return false;
  if (fund && fund.singleUserOverride === true) return true;
  const participants = [...excluded, ...(doc.approvals || []).map((approval) => approval.by)];
  return !participants.some((user) => user && idOf(user) === idOf(actor));
};

module.exports = { canDecide };
