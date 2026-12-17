const engine = require('../approval/approval.engine');

const idOf = (value) => String((value && (value._id || value.id)) || value);

/** Match the per-fund separation rules enforced when an approval is recorded. */
const canDecide = (doc, actor, fund, excluded = []) => {
  if (!actor || !engine.canDecide(doc, actor, { segregation: false })) return false;
  if (fund && fund.singleUserOverride === true) return true;
  const participants = [...excluded, ...(doc.approvals || []).map((approval) => approval.by)];
  return !participants.some((user) => user && idOf(user) === idOf(actor));
};

/** A strict fund cannot hand cash to its own sole custodian. Reject this before approval. */
const canRequestAdvance = (fund, actor) =>
  !!actor && (fund.singleUserOverride === true || idOf(fund.custodian) !== idOf(actor));

/** Custodian checks are separate from Finance's canVerify flag and still enforce separation. */
const canCheckAdvance = (fund, actor, requester) =>
  !!actor &&
  (actor.role === 'superadmin' || idOf(fund.custodian) === idOf(actor)) &&
  (fund.singleUserOverride === true || idOf(requester) !== idOf(actor));

module.exports = { canDecide, canRequestAdvance, canCheckAdvance };
