const crypto = require('crypto');
const httpStatus = require('http-status');
const { User, Site, AccessRole } = require('../models');
const ApiError = require('../utils/ApiError');
const { ACCESS_ROLE_DEFAULT } = require('../constant/roles');
const { isUnrestricted, findExceedingRights } = require('../utils/permissionRights');
const proappsUserService = require('./proappsUser.service');

const idOf = (value) => String(value?._id ?? value?.id ?? value);

/**
 * Make sure access roles can be assigned by the actor within the given site:
 * they must exist, be a default role or belong to the same site, must not grant rights
 * the actor does not have, and the default Super Admin role can only be granted by a Super Admin.
 * @param {Array<string>} accessRoleIds
 * @param {Object} options
 * @param {ObjectId|string} options.site
 * @param {Object} options.actor - `req.user`
 */
const assertAssignableAccessRoles = async (accessRoleIds, { site, actor }) => {
  const ids = [...new Set((accessRoleIds || []).map(String))];
  if (ids.length === 0) return;

  const accessRoles = await AccessRole.find({ _id: { $in: ids } });
  if (accessRoles.length !== ids.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Access role not found');
  }

  accessRoles.forEach((role) => {
    if (!role.isDefault && idOf(role.site) !== String(site)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Access role not found');
    }
    if (role.isDefault && role.name === ACCESS_ROLE_DEFAULT.SUPERADMIN && !isUnrestricted(actor)) {
      throw new ApiError(httpStatus.FORBIDDEN, 'Only Super Admin can assign the Super Admin role');
    }
    // nobody can hand out rights they do not have themselves
    const exceeding = findExceedingRights(role.menuAccessRolePermission, actor);
    if (exceeding.length > 0) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        `Role "${role.name}" grants rights you do not have (${exceeding.slice(0, 3).join(', ')}${
          exceeding.length > 3 ? ', ...' : ''
        })`
      );
    }
  });
};

/**
 * A site must always keep at least one active Super Admin. Throws when `user` is the last
 * one and the change (deactivation or removing the role) would leave the site without.
 * @param {User} user - user before the change
 * @param {Object} change
 * @param {boolean} [change.isActive]
 * @param {Array<string>} [change.accessRole] - new access role ids (undefined = unchanged)
 */
const assertSiteKeepsSuperAdmin = async (user, { isActive, accessRole }) => {
  const superAdminRole = await AccessRole.findOne({ isDefault: true, name: ACCESS_ROLE_DEFAULT.SUPERADMIN });
  if (!superAdminRole) return;

  const roleId = String(superAdminRole.id);
  const isSuperAdmin = user.role === 'superadmin' || (user.accessRole || []).some((r) => idOf(r) === roleId);
  if (!isSuperAdmin) return;

  const staysSuperAdmin = user.role === 'superadmin' || accessRole === undefined || accessRole.map(String).includes(roleId);
  if (isActive !== false && staysSuperAdmin) return;

  const others = await User.countDocuments({
    _id: { $ne: user.id },
    site: idOf(user.site),
    isActive: { $ne: false },
    $or: [{ accessRole: superAdminRole.id }, { role: 'superadmin' }],
  });
  if (others === 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'The site must keep at least one active Super Admin');
  }
};

/**
 * Create a user
 * @param {Object} userBody
 * @returns {Promise<User>}
 */
const createUser = async (userBody) => {
  if (!(await Site.findById(userBody.site))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Unregistered site');
  }
  const email = String(userBody.email).trim().toLowerCase();
  if (await User.isEmailTaken(email)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Email sudah terdaftar sebagai pengguna Jurnal');
  }
  return User.create({ ...userBody, email });
};

/**
 * Query for users
 * @param {Object} filter - Mongo filter
 * @param {Object} options - Query options
 * @param {string} [options.sortBy] - Sort option in the format: sortField:(desc|asc)
 * @param {number} [options.limit] - Maximum number of results per page (default = 10)
 * @param {number} [options.page] - Current page (default = 1)
 * @returns {Promise<QueryResult>}
 */
const queryUsers = async (filter, options) => {
  const users = await User.paginate(filter, options);
  return users;
};

/**
 * Get user by id
 * @param {ObjectId} id
 * @returns {Promise<User>}
 */
const getUserById = async (id) => {
  return User.findById(id);
};

/**
 * Get user by email
 * @param {string} email
 * @param {ObjectId|string} [site] - when given, only a user of this site is returned
 * @returns {Promise<User>}
 */
const getUserByEmail = async (email, site) => {
  return User.findOne(site ? { email, site } : { email });
};

/**
 * Update user by id
 * @param {ObjectId} userId
 * @param {Object} updateBody
 * @param {ObjectId|string} [site] - when given, the user must belong to this site
 * @returns {Promise<User>}
 */
const updateUserById = async (userId, updateBody, site) => {
  const user = await getUserById(userId);
  if (!user || (site && idOf(user.site) !== String(site))) {
    throw new ApiError(httpStatus.NOT_FOUND, 'User not found');
  }
  const normalized = {
    ...updateBody,
    ...(updateBody.email ? { email: String(updateBody.email).trim().toLowerCase() } : {}),
  };
  if (normalized.email && (await User.isEmailTaken(normalized.email, userId))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Email sudah terdaftar sebagai pengguna Jurnal');
  }
  if (updateBody.isActive !== undefined || updateBody.accessRole !== undefined) {
    await assertSiteKeepsSuperAdmin(user, updateBody);
  }
  Object.assign(user, normalized);
  await user.save();
  return user;
};

/**
 * Change the password of a user after checking the current one
 * @param {User} user
 * @param {string} currentPassword
 * @param {string} newPassword
 * @returns {Promise<User>}
 */
const changePassword = async (user, currentPassword, newPassword) => {
  if (!(await user.isPasswordMatch(currentPassword))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Current password is incorrect');
  }
  if (currentPassword === newPassword) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'New password must be different from the current password');
  }
  Object.assign(user, { password: newPassword });
  await user.save();
  return user;
};

/**
 * Count users (any site) that hold an access role
 * @param {ObjectId|string} accessRoleId
 * @returns {Promise<number>}
 */
const countUsersByAccessRole = async (accessRoleId) => {
  return User.countDocuments({ accessRole: accessRoleId });
};

/**
 * Delete user by id
 * @param {ObjectId} userId
 * @returns {Promise<User>}
 */
const deleteUserById = async (userId) => {
  const user = await getUserById(userId);
  if (!user) {
    throw new ApiError(httpStatus.NOT_FOUND, 'User not found');
  }
  await user.remove();
  return user;
};

/**
 * Get user by external user id and site
 * @param {string} externalUserId
 * @param {ObjectId|string} site
 * @returns {Promise<User>}
 */
const getUserByExternalUserIdAndSite = async (externalUserId, site) => {
  return User.findOne({ external_user_id: externalUserId, site });
};

/**
 * Return an active account explicitly linked by a Jurnal user administrator.
 * @param {Object} payload
 * @param {string} payload.externalUserId
 * @param {string} payload.externalSiteId - The external provider's site id, stored for reference.
 * @param {ObjectId|string} payload.site - Local MongoDB ObjectId of the Site document.
 * @returns {Promise<User>}
 */
const getLinkedOAuthUser = async ({ externalUserId, externalSiteId, site }) => {
  const externalId = String(externalUserId);
  const user = await getUserByExternalUserIdAndSite(externalId, site);

  if (
    !user ||
    user.proapps_linked !== true ||
    user.isActive === false ||
    String(user.external_site_id) !== String(externalSiteId)
  ) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Akun ProApps belum ditautkan ke pengguna Jurnal yang aktif');
  }

  return user;
};

/**
 * Prepare manual or explicitly linked user data without accepting external identity fields from the client.
 * @param {Object} body
 * @param {string} site
 * @param {Object} [existing]
 * @returns {Promise<Object>}
 */
const prepareUserSource = async (body, site, existing) => {
  const { source, proapps_user_id: selectedId, ...profile } = body;
  if (existing && source === undefined) {
    return existing.proapps_linked ? { ...profile, name: existing.name, email: existing.email } : profile;
  }
  if (
    existing &&
    existing.proapps_linked &&
    profile.isActive === false &&
    source === 'proapps' &&
    selectedId === existing.external_user_id
  ) {
    return { ...profile, name: existing.name, email: existing.email };
  }
  const selectedSource = source || (existing && existing.proapps_linked ? 'proapps' : 'manual');
  if (selectedSource === 'manual') {
    return { ...profile, proapps_linked: false, external_user_id: undefined, external_site_id: undefined };
  }

  const identity = await proappsUserService.getIdentity(site, selectedId || (existing && existing.external_user_id));
  const linked = await User.findOne({ site, external_user_id: identity.id });
  if (linked && (!existing || idOf(linked) !== idOf(existing))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Pengguna ProApps sudah ditautkan ke pengguna Jurnal lain');
  }

  return {
    ...profile,
    name: identity.name,
    email: identity.email,
    ...(!existing && !profile.password ? { password: `${crypto.randomBytes(24).toString('hex')}A1` } : {}),
    proapps_linked: true,
    external_user_id: identity.id,
    external_site_id: identity.externalSiteId,
  };
};

/**
 * Check only the requested linked identity in the authenticated external application's site.
 * @param {string} siteId
 * @param {string} externalUserId
 * @param {string} externalSiteId
 * @returns {Promise<boolean>}
 */
const hasProappsAccess = async (siteId, externalUserId, externalSiteId) => {
  const site = await Site.findById(siteId);
  if (!site || !site.external_site_id || String(site.external_site_id) !== String(externalSiteId)) return false;

  return !!(await User.exists({
    site: siteId,
    external_user_id: externalUserId,
    external_site_id: externalSiteId,
    proapps_linked: true,
    isActive: { $ne: false },
  }));
};

module.exports = {
  prepareUserSource,
  hasProappsAccess,
  assertAssignableAccessRoles,
  changePassword,
  countUsersByAccessRole,
  createUser,
  queryUsers,
  getUserById,
  getUserByEmail,
  getUserByExternalUserIdAndSite,
  getLinkedOAuthUser,
  updateUserById,
  deleteUserById,
};
