const idOf = (value) => String(value && value._id ? value._id : value);

/**
 * Whether a user may see an account, by the account's access settings.
 * @param {Object} account - account (or populated sub account) with isAllUser/allowedUsers/allowedRoles
 * @param {string} userId
 * @param {string[]} userRoleIds
 * @returns {boolean}
 */
const canUserAccessAccount = (account, userId, userRoleIds = []) => {
  if (account.isAllUser) return true;
  if ((account.allowedUsers || []).some((id) => idOf(id) === String(userId))) return true;
  const roleIds = new Set(userRoleIds.map(String));
  return (account.allowedRoles || []).some((id) => roleIds.has(idOf(id)));
};

module.exports = { canUserAccessAccount };
