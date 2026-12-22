const httpStatus = require('http-status');
const pick = require('../utils/pick');
const ApiError = require('../utils/ApiError');
const config = require('../config/config');
const ApiResponse = require('../utils/ApiResponse');
const proappsUserService = require('../services/proappsUser.service');
const catchAsync = require('../utils/catchAsync');
const { userService, tokenService, menuService, rbacAuditLogService } = require('../services');

const { RBAC_AUDIT_ACTION, summarizeUser } = rbacAuditLogService;

const createUserSite = catchAsync(async (req, res) => {
  req.body.role = 'user';
  req.body.site = req.site.id;
  await userService.assertAssignableAccessRoles(req.body.accessRole, { site: req.site.id, actor: req.user });
  const body = await userService.prepareUserSource(req.body, req.site.id);
  const user = await userService.createUser(body);
  await rbacAuditLogService.record({
    req,
    action: RBAC_AUDIT_ACTION.USER_CREATE,
    targetType: 'User',
    targetId: user.id,
    targetName: user.email,
    after: summarizeUser(user),
  });
  res.status(httpStatus.CREATED).send(user);
});

const getUsersSite = catchAsync(async (req, res) => {
  const filter = { ...pick(req.query, ['name', 'role']), site: req.site.id };
  const options = pick(req.query, ['sortBy', 'limit', 'page']);
  const result = await userService.queryUsers(filter, options);
  res.send(result);
});

const updateUser = catchAsync(async (req, res) => {
  const { userId } = req.params;
  if (req.body.isActive === false && String(req.user.id) === String(userId)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'You cannot deactivate your own account');
  }
  await userService.assertAssignableAccessRoles(req.body.accessRole, { site: req.site.id, actor: req.user });

  const existing = await userService.getUserById(userId);
  if (!existing || String(existing.site._id || existing.site.id || existing.site) !== String(req.site.id)) {
    throw new ApiError(httpStatus.NOT_FOUND, 'User not found');
  }
  const before = summarizeUser(existing);
  const body = await userService.prepareUserSource(req.body, req.site.id, existing);
  const user = await userService.updateUserById(userId, body, req.site.id);

  // a new password or a deactivation must end the sessions of that user
  if (req.body.password || req.body.isActive === false || req.body.source !== undefined) {
    await tokenService.revokeUserRefreshTokens(user.id);
  }
  await rbacAuditLogService.record({
    req,
    action: RBAC_AUDIT_ACTION.USER_UPDATE,
    targetType: 'User',
    targetId: user.id,
    targetName: user.email,
    before,
    after: { ...summarizeUser(user), ...(req.body.password ? { passwordChanged: true } : {}) },
  });
  res.send(user);
});

const getMe = catchAsync(async (req, res) => {
  res.send(req.user);
});

const getMyPermissions = catchAsync(async (req, res) => {
  const { user } = req;
  let permissions;
  if (user.role === 'superadmin') {
    const menus = await menuService.getMenus();
    permissions = menus.map((m) => ({
      menuId: m.menuId,
      name: m.name,
      create: true,
      read: true,
      update: true,
      delete: true,
    }));
  } else {
    permissions = (user.mergedPermissions || []).map((p) => ({
      menuId: p.menu.menuId,
      name: p.menu.name,
      create: !!p.create,
      read: !!p.read,
      update: !!p.update,
      delete: !!p.delete,
    }));
  }
  // Manage Sites is limited to specific accounts, so the UI cannot infer it from the permissions alone
  const canManageSites = config.siteManagerEmails.includes(String(user.email || '').toLowerCase());
  res.send({ role: user.role, permissions, canManageSites });
});

const changeMyPassword = catchAsync(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  await userService.changePassword(req.user, currentPassword, newPassword);
  await tokenService.revokeUserRefreshTokens(req.user.id);
  await rbacAuditLogService.record({
    req,
    action: RBAC_AUDIT_ACTION.USER_PASSWORD_CHANGE,
    targetType: 'User',
    targetId: req.user.id,
    targetName: req.user.email,
  });
  res.status(httpStatus.NO_CONTENT).send();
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
  getProappsUsers: catchAsync(async (req, res) => {
    const result = await proappsUserService.listUsers(req.site.id, req.query);
    return ApiResponse.success(res, httpStatus.OK, 'Daftar pengguna ProApps berhasil dimuat', result);
  }),
  getProappsAccess: catchAsync(async (req, res) => {
    const allowed = await userService.hasProappsAccess(req.site.id, req.query.external_user_id, req.query.external_site_id);
    return ApiResponse.success(res, httpStatus.OK, 'Status akses Accounting', { allowed });
  }),
  createUserSite,
  getUsersSite,
  updateUser,
  getMe,
  getMyPermissions,
  changeMyPassword,
  getUserByEmail,
};
