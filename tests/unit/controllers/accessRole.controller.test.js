const mockServices = {
  accessRoleService: { getAccessRoleByIdBySiteId: jest.fn(), createAdditionalAccessRoles: jest.fn() },
  menuService: { getMenus: jest.fn() },
  menuAccessRolePermissionService: { createMenuAccessRolePermission: jest.fn(), deleteManyIds: jest.fn() },
};
jest.mock('../../../src/services', () => mockServices);

const accessRoleController = require('../../../src/controllers/accessRole.controller');

const { accessRoleService, menuService, menuAccessRolePermissionService } = mockServices;

// catchAsync does not return the handler promise, so wait until it answers or fails
const run = (handler, req) =>
  new Promise((resolve) => {
    const res = { send: jest.fn() };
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
