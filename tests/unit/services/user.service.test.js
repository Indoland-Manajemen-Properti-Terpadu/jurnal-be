const mockAccessRoleFind = jest.fn();
jest.mock('../../../src/models', () => ({
  User: {},
  Site: {},
  AccessRole: { find: (...args) => mockAccessRoleFind(...args) },
}));

const { assertAssignableAccessRoles } = require('../../../src/services/user.service');

const site = '65f000000000000000000001';
const otherSite = '65f000000000000000000002';
const own = { _id: 'a', isDefault: false, site };
const foreign = { _id: 'b', isDefault: false, site: { _id: otherSite } };
const defaultAdmin = { _id: 'c', isDefault: true, name: 'Admin' };
const defaultSuper = { _id: 'd', isDefault: true, name: 'Super Admin' };

const assign = (roles, actor = { role: 'user', accessRole: [] }) => {
  mockAccessRoleFind.mockResolvedValue(roles);
  return assertAssignableAccessRoles(
    roles.map((r) => r._id),
    { site, actor }
  );
};

describe('assertAssignableAccessRoles', () => {
  test('does nothing for an empty list', async () => {
    await expect(assertAssignableAccessRoles(undefined, { site, actor: {} })).resolves.toBeUndefined();
    expect(mockAccessRoleFind).not.toHaveBeenCalled();
  });

  test('allows own site roles and default roles', async () => {
    await expect(assign([own, defaultAdmin])).resolves.toBeUndefined();
  });

  test('rejects roles of another site', async () => {
    await expect(assign([foreign])).rejects.toMatchObject({ statusCode: 400 });
  });

  test('rejects unknown role ids', async () => {
    mockAccessRoleFind.mockResolvedValue([own]);
    await expect(assertAssignableAccessRoles(['a', 'zzz'], { site, actor: {} })).rejects.toMatchObject({ statusCode: 400 });
  });

  test('only a Super Admin (or the API) can assign the Super Admin role', async () => {
    await expect(assign([defaultSuper])).rejects.toMatchObject({ statusCode: 403 });
    await expect(assign([defaultSuper], { role: 'user', accessRole: [defaultAdmin] })).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(assign([defaultSuper], { role: 'user', accessRole: [defaultSuper] })).resolves.toBeUndefined();
    await expect(assign([defaultSuper], { role: 'superadmin' })).resolves.toBeUndefined();
    await expect(assign([defaultSuper], { isApiToken: true })).resolves.toBeUndefined();
  });
});
