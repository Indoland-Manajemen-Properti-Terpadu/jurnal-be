const SUBMIT_ACTION = 'Dikirim untuk persetujuan';

/** People who prepared or submitted an opname cannot decide it, except for Super Admin. */
const involvedIn = (doc) => {
  const submitter = [...(doc.history || [])].reverse().find((entry) => entry.action === SUBMIT_ACTION);
  return [doc.createdBy, submitter && submitter.user].filter(Boolean).map(String);
};

const submittedAt = (doc) => {
  const submission = [...(doc.history || [])].reverse().find((entry) => entry.action === SUBMIT_ACTION);
  return submission?.at || doc.createdAt || null;
};

const canDecide = (doc, userId, { canApprove = false, isSuperAdmin = false } = {}) => {
  if (!canApprove || doc.status !== 'pending_approval') return false;
  if (isSuperAdmin) return true;
  return Boolean(userId) && !involvedIn(doc).includes(String(userId));
};

module.exports = { canDecide, involvedIn, submittedAt };
