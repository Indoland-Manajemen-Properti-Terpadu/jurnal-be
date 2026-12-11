const { canDecide } = require('../approval/approval.engine');

const idOf = (value) => {
  if (!value) return null;
  return String((value && (value._id || value.id)) || value);
};

/** Select only active, same-site users who can decide this exact waiting level. */
const eligibleApprovalRecipients = (doc, users, senderId, { segregation = false } = {}) => {
  const siteId = idOf(doc.site);
  const excludedSenderId = idOf(senderId);

  return users.filter(
    (user) =>
      user.isActive !== false &&
      idOf(user.site) === siteId &&
      idOf(user) !== excludedSenderId &&
      canDecide(doc, user, { segregation })
  );
};

module.exports = { eligibleApprovalRecipients };
