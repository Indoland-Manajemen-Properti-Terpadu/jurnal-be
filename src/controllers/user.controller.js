const httpStatus = require('http-status');
const pick = require('../utils/pick');
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { userService } = require('../services');

const createUserSite = catchAsync(async (req, res) => {
  req.body.role = 'user';
  req.body.site = req.site.id;
  await userService.assertAssignableAccessRoles(req.body.accessRole, { site: req.site.id, actor: req.user });
  const user = await userService.createUser(req.body);
  res.status(httpStatus.CREATED).send(user);
});

const getUsersSite = catchAsync(async (req, res) => {
  const filter = { ...pick(req.query, ['name', 'role']), site: req.site.id };
  const options = pick(req.query, ['sortBy', 'limit', 'page']);
  const result = await userService.queryUsers(filter, options);
  res.send(result);
});

const updateUser = catchAsync(async (req, res) => {
  await userService.assertAssignableAccessRoles(req.body.accessRole, { site: req.site.id, actor: req.user });
  const user = await userService.updateUserById(req.params.userId, req.body, req.site.id);
  res.send(user);
});

const getUserByEmail = catchAsync(async (req, res) => {
  const email = req.query.email || req.body?.email;
  const user = email ? await userService.getUserByEmail(email, req.site.id) : null;
  if (!user) {
    throw new ApiError(httpStatus.NOT_FOUND, 'User not found');
  }
  res.send(user);
});

module.exports = {
  createUserSite,
  getUsersSite,
  updateUser,
  getUserByEmail,
};
