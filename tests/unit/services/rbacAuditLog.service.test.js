const mockCreate = jest.fn();
jest.mock('../../../src/models/rbacAuditLog.model', () => ({
  RbacAuditLog: { create: (...args) => mockCreate(...args), paginate: jest.fn() },
  RBAC_AUDIT_ACTION: {},
}));
jest.mock('../../../src/config/logger', () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn() }));

const { summarizeUser, summarizeRole, record } = require('../../../src/services/rbacAuditLog.service');

describe('rbacAuditLog.service', () => {
  beforeEach(() => jest.clearAllMocks());

  test('summarizeUser never includes the password and treats missing isActive as active', () => {
    const summary = summarizeUser({ name: 'A', email: 'a@x.id', password: 'secret', accessRole: [{ _id: 'r1' }, 'r2'] });
    expect(summary).toEqual({
      name: 'A',
      email: 'a@x.id',
      isActive: true,
      accessRole: ['r1', 'r2'],
      proappsLinked: false,
      externalUserId: undefined,
      externalSiteId: undefined,
    });
    expect(summarizeUser(null)).toBeUndefined();
  });

  test('summarizeRole keeps only granted rights for populated and input permissions', () => {
    const summary = summarizeRole({
      name: 'R',
      permissions: [
        { menu: { menuId: 'JP-SALES' }, create: true, read: true, update: false, delete: false },
        { menuId: 'JP-GL', read: true, delete: true },
        { menuId: 'JP-NONE', read: false },
      ],
    });
    expect(summary.permissions).toEqual({ 'JP-SALES': 'cr', 'JP-GL': 'rd' });
  });

  test('record stores site, actor and target', async () => {
    await record({
      req: { site: { id: 's1' }, user: { id: 'u1', name: 'Admin' } },
      action: 'USER_CREATE',
      targetType: 'User',
      targetId: 't1',
    });
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ site: 's1', actor: { id: 'u1', name: 'Admin' }, targetId: 't1' })
    );
  });

  test('record never throws when the log cannot be written', async () => {
    mockCreate.mockRejectedValue(new Error('db down'));
    await expect(record({ req: {}, action: 'USER_CREATE', targetType: 'User' })).resolves.toBeUndefined();
  });
});
