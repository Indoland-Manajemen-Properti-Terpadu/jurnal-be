const httpStatus = require('http-status');
const pick = require('../utils/pick');
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { userService, siteService } = require('../services');
const { User } = require('../models');

/**
 * @unused
 */
const createUser = catchAsync(async (req, res) => {
  const user = await userService.createUser(req.body);
  res.status(httpStatus.CREATED).send(user);
});

const createUserSite = catchAsync(async (req, res) => {
  req.body.role = 'user';
  req.body.site = req.site.id;
  await userService.assertAssignableAccessRoles(req.body.accessRole, { site: req.site.id, actor: req.user });
  const user = await userService.createUser(req.body);
  res.status(httpStatus.CREATED).send(user);
});

/**
 * @unused
 */
const getUsers = catchAsync(async (req, res) => {
  const filter = pick(req.query, ['name', 'role']);
  const options = pick(req.query, ['sortBy', 'limit', 'page']);
  const result = await userService.queryUsers(filter, options);
  res.send(result);
});

const getUsersSite = catchAsync(async (req, res) => {
  const filter = { ...pick(req.query, ['name', 'role']), site: req.site.id };
  const options = pick(req.query, ['sortBy', 'limit', 'page']);
  const result = await userService.queryUsers(filter, options);
  res.send(result);
});

/**
 * @unused
 */
const getUser = catchAsync(async (req, res) => {
  const user = await userService.getUserById(req.params.userId);
  if (!user) {
    throw new ApiError(httpStatus.NOT_FOUND, 'User not found');
  }
  res.send(user);
});

const updateUser = catchAsync(async (req, res) => {
  await userService.assertAssignableAccessRoles(req.body.accessRole, { site: req.site.id, actor: req.user });
  const user = await userService.updateUserById(req.params.userId, req.body, req.site.id);
  res.send(user);
});

/**
 * @unused
 */
const deleteUser = catchAsync(async (req, res) => {
  await userService.deleteUserById(req.params.userId);
  res.status(httpStatus.NO_CONTENT).send();
});

/**
 * @unused
 */
const syncUsers = catchAsync(async (req, res) => {
  const site = await siteService.getSiteByToken(req.body.site_token);
  req.body.users.map(async (user) => {
    if (!(await User.isEmailTaken(user.login_user))) {
      const payload = {
        email: user.login_user,
        password: 'password123',
        name: user.nama_user,
        site: site.id,
      };
      await userService.createUser(payload);
    }
  });
  res.status(httpStatus.OK).send(req.body.users);
});

const getUserByEmail = catchAsync(async (req, res) => {
  const user = await userService.getUserByEmail(req.body.email);

  res.send(user);
});

module.exports = {
  createUser,
  createUserSite,
  getUsers,
  getUsersSite,
  getUser,
  updateUser,
  deleteUser,
  syncUsers,
  getUserByEmail,
};
