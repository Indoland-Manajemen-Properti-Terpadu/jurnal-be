const httpStatus = require('http-status');
const { User, Site } = require('../models');
const ApiError = require('../utils/ApiError');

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
 * @returns {Promise<User>}
 */
const getUserByEmail = async (email) => {
  return User.findOne({ email });
};

/**
 * Update user by id
 * @param {ObjectId} userId
 * @param {Object} updateBody
 * @returns {Promise<User>}
 */
const updateUserById = async (userId, updateBody) => {
  const user = await getUserById(userId);
  if (!user) {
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
  createUser,
  queryUsers,
  getUserById,
  getUserByEmail,
  getUserByExternalUserIdAndSite,
  upsertOAuthUser,
  updateUserById,
  deleteUserById,
};
