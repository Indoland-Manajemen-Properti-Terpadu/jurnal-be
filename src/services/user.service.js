const httpStatus = require('http-status');
const { User, Site, AccessRole } = require('../models');
const ApiError = require('../utils/ApiError');
const { ACCESS_ROLE_DEFAULT } = require('../constant/roles');

const idOf = (value) => String(value?._id ?? value?.id ?? value);

const isSuperAdminActor = (actor = {}) =>
  actor.role === 'superadmin' ||
  !!actor.isApiToken ||
  (actor.accessRole || []).some((r) => r.isDefault && r.name === ACCESS_ROLE_DEFAULT.SUPERADMIN);

/**
 * Make sure access roles can be assigned by the actor within the given site:
 * they must exist, be a default role or belong to the same site, and the default
 * Super Admin role can only be granted by a Super Admin.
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
    if (role.isDefault && role.name === ACCESS_ROLE_DEFAULT.SUPERADMIN && !isSuperAdminActor(actor)) {
      throw new ApiError(httpStatus.FORBIDDEN, 'Only Super Admin can assign the Super Admin role');
    }
  });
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
  if (await User.isEmailTaken(userBody.email)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Email already taken');
  }
  return User.create(userBody);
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
  if (updateBody.email && (await User.isEmailTaken(updateBody.email, userId))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Email already taken');
  }
  Object.assign(user, updateBody);
  await user.save();
  return user;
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
 * Create or update oauth user by external identity
 * @param {Object} payload
 * @param {string} payload.externalUserId
 * @param {string} payload.externalSiteId - The external provider's site id, stored for reference.
 * @param {ObjectId|string} payload.site - Local MongoDB ObjectId of the Site document.
 * @param {string} payload.name
 * @param {string} payload.email
 * @param {string} payload.password - Auto-generated to satisfy local user schema requirements.
 * @returns {Promise<User>}
 */
const upsertOAuthUser = async ({ externalUserId, externalSiteId, site, name, email, password }) => {
  const externalId = String(externalUserId);
  const user = await getUserByExternalUserIdAndSite(externalId, site);

  if (!user) {
    return createUser({
      name,
      email,
      password,
      site,
      role: 'superadmin',
      external_user_id: externalId,
      external_site_id: externalSiteId ? String(externalSiteId) : undefined,
    });
  }

  const updateBody = {};
  if (name && user.name !== name) {
    updateBody.name = name;
  }
  if (email && user.email !== email) {
    updateBody.email = email;
  }
  if (externalSiteId && user.external_site_id !== String(externalSiteId)) {
    updateBody.external_site_id = String(externalSiteId);
  }

  if (Object.keys(updateBody).length === 0) {
    return user;
  }

  return updateUserById(user.id, updateBody);
};

module.exports = {
  assertAssignableAccessRoles,
  createUser,
  queryUsers,
  getUserById,
  getUserByEmail,
  getUserByExternalUserIdAndSite,
  upsertOAuthUser,
  updateUserById,
  deleteUserById,
};
