const mockServices = {
  accessRoleService: {
    getAccessRoleByIdBySiteId: jest.fn(),
    createAdditionalAccessRoles: jest.fn(),
    deleteAccessRole: jest.fn(),
  },
  userService: { countUsersByAccessRole: jest.fn() },
  rbacAuditLogService: {
    RBAC_AUDIT_ACTION: { ROLE_CREATE: 'ROLE_CREATE', ROLE_UPDATE: 'ROLE_UPDATE', ROLE_DELETE: 'ROLE_DELETE' },
    summarizeRole: jest.fn((role) => role),
    record: jest.fn(),
  },
  menuService: { getMenus: jest.fn() },
  menuAccessRolePermissionService: { createMenuAccessRolePermission: jest.fn(), deleteManyIds: jest.fn() },
};
jest.mock('../../../src/services', () => mockServices);
// the controller asks the approval module whether a role is still used; it would query the database
jest.mock('../../../src/modules/approval/approval.service', () => ({
  getGrantsOfRole: jest.fn().mockResolvedValue([]),
  isRoleUsed: jest.fn().mockResolvedValue(false),
}));

const accessRoleController = require('../../../src/controllers/accessRole.controller');

const { accessRoleService, menuService, menuAccessRolePermissionService, userService, rbacAuditLogService } = mockServices;

// catchAsync does not return the handler promise, so wait until it answers or fails
const run = (handler, req) =>
  new Promise((resolve) => {
    const res = { send: jest.fn(), status: jest.fn(() => res) };
    const next = jest.fn();
    res.send.mockImplementation(() => resolve({ res, next }));
    next.mockImplementation(() => resolve({ res, next }));
    handler(req, res, next);
  });

describe('accessRole.controller updateAdditionalAccessRoles', () => {
  const calls = [];
  let role;
  const req = () => ({
    params: { id: 'role1' },
    body: { name: 'New', menuAccessRolePermission: [{ menuId: 'JP-SALES', read: true }] },
    site: { id: 'site1' },
    user: { role: 'superadmin' },
  });

  beforeEach(() => {
    jest.clearAllMocks();
    calls.length = 0;
    role = { menuAccessRolePermission: [{ id: 'old1' }, { id: 'old2' }], save: jest.fn(async () => calls.push('save')) };
    accessRoleService.getAccessRoleByIdBySiteId.mockResolvedValue(role);
    menuService.getMenus.mockResolvedValue([{ id: 'm1', menuId: 'JP-SALES' }]);
    menuAccessRolePermissionService.createMenuAccessRolePermission.mockImplementation(async () => {
      calls.push('create');
      return [{ id: 'new1' }];
    });
    menuAccessRolePermissionService.deleteManyIds.mockImplementation(async (ids) => calls.push(`delete:${ids.join(',')}`));
  });

  test('creates the new permissions and saves the role before deleting the old ones', async () => {
    const { res, next } = await run(accessRoleController.updateAdditionalAccessRoles, req());
    expect(next).not.toHaveBeenCalled();
    expect(calls).toEqual(['create', 'save', 'delete:old1,old2']);
    expect(role.menuAccessRolePermission).toEqual(['new1']);
    expect(res.send).toHaveBeenCalledWith(role);
  });

  test('keeps the old permissions and removes the new ones when saving fails', async () => {
    role.save.mockRejectedValue(new Error('db down'));
    const { next } = await run(accessRoleController.updateAdditionalAccessRoles, req());
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'db down' }));
    expect(menuAccessRolePermissionService.deleteManyIds).toHaveBeenCalledTimes(1);
    expect(menuAccessRolePermissionService.deleteManyIds).toHaveBeenCalledWith(['new1']);
  });

  test('returns 404 and creates nothing when the role is not found', async () => {
    accessRoleService.getAccessRoleByIdBySiteId.mockResolvedValue(null);
    const { next } = await run(accessRoleController.updateAdditionalAccessRoles, req());
    expect(next.mock.calls[0][0].statusCode).toBe(404);
    expect(menuAccessRolePermissionService.createMenuAccessRolePermission).not.toHaveBeenCalled();
  });
});

describe('accessRole.controller deleteAccessRole', () => {
  const req = () => ({ params: { id: 'role1' }, site: { id: 'site1' } });
  let role;

  beforeEach(() => {
    jest.clearAllMocks();
    role = { name: 'Custom', menuAccessRolePermission: [{ id: 'p1' }, { id: 'p2' }] };
    accessRoleService.getAccessRoleByIdBySiteId.mockResolvedValue(role);
    userService.countUsersByAccessRole.mockResolvedValue(0);
  });

  test('returns 404 for default or foreign roles (not found within the site)', async () => {
    accessRoleService.getAccessRoleByIdBySiteId.mockResolvedValue(null);
    const { next } = await run(accessRoleController.deleteAccessRole, req());
    expect(next.mock.calls[0][0].statusCode).toBe(404);
    expect(accessRoleService.deleteAccessRole).not.toHaveBeenCalled();
  });

  test('returns 409 when the role is still assigned to users', async () => {
    userService.countUsersByAccessRole.mockResolvedValue(2);
    const { next } = await run(accessRoleController.deleteAccessRole, req());
    expect(next.mock.calls[0][0].statusCode).toBe(409);
    expect(accessRoleService.deleteAccessRole).not.toHaveBeenCalled();
  });

  test('deletes the role and its permissions and writes an audit log', async () => {
    const { res, next } = await run(accessRoleController.deleteAccessRole, req());
    expect(next).not.toHaveBeenCalled();
    expect(accessRoleService.deleteAccessRole).toHaveBeenCalledWith('role1');
    expect(menuAccessRolePermissionService.deleteManyIds).toHaveBeenCalledWith(['p1', 'p2']);
    expect(rbacAuditLogService.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'ROLE_DELETE' }));
    expect(res.send).toHaveBeenCalled();
  });
});

describe('accessRole.controller privilege escalation', () => {
  const restricted = { role: 'user', accessRole: [], mergedPermissions: [{ menu: { menuId: 'JP-SETT' }, read: true }] };
  const body = (extra = {}) => ({ name: 'R', menuAccessRolePermission: [{ menuId: 'JP-SALES', read: true }], ...extra });

  beforeEach(() => {
    jest.clearAllMocks();
    menuService.getMenus.mockResolvedValue([{ id: 'm1', menuId: 'JP-SALES' }]);
    menuAccessRolePermissionService.createMenuAccessRolePermission.mockResolvedValue([{ id: 'new1' }]);
    accessRoleService.createAdditionalAccessRoles.mockResolvedValue({ id: 'r1' });
  });

  test('rejects creating a role with rights the creator does not hold', async () => {
    const { next } = await run(accessRoleController.createAdditionalAccessRoles, {
      body: body(),
      site: { id: 's1' },
      user: restricted,
    });
    expect(next.mock.calls[0][0].statusCode).toBe(403);
    expect(menuAccessRolePermissionService.createMenuAccessRolePermission).not.toHaveBeenCalled();
  });

  test('allows creating a role within the creator rights and for unrestricted actors', async () => {
    const within = { ...restricted, mergedPermissions: [{ menu: { menuId: 'JP-SALES' }, read: true }] };
    expect(
      (await run(accessRoleController.createAdditionalAccessRoles, { body: body(), site: { id: 's1' }, user: within })).next
    ).not.toHaveBeenCalled();
    expect(
      (
        await run(accessRoleController.createAdditionalAccessRoles, {
          body: body(),
          site: { id: 's1' },
          user: { role: 'superadmin' },
        })
      ).next
    ).not.toHaveBeenCalled();
  });

  test('re-saving an existing role does not count its current rights as new grants', async () => {
    const role = {
      menuAccessRolePermission: [{ id: 'old1', menu: { menuId: 'JP-SALES' }, read: true }],
      save: jest.fn(),
    };
    accessRoleService.getAccessRoleByIdBySiteId.mockResolvedValue(role);
    const { next } = await run(accessRoleController.updateAdditionalAccessRoles, {
      params: { id: 'r1' },
      body: body({ name: 'Renamed' }),
      site: { id: 's1' },
      user: restricted,
    });
    expect(next).not.toHaveBeenCalled();
  });
});
