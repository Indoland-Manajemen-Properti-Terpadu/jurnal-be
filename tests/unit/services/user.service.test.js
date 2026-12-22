const mockAccessRoleFind = jest.fn();
const mockAccessRoleFindOne = jest.fn();
const mockUserFindById = jest.fn();
const mockUserCount = jest.fn();
jest.mock('../../../src/services/proappsUser.service', () => ({ getIdentity: jest.fn() }));
jest.mock('../../../src/models', () => ({
  User: {
    findById: (...args) => mockUserFindById(...args),
    countDocuments: (...args) => mockUserCount(...args),
    isEmailTaken: async () => false,
  },
  Site: {},
  AccessRole: { find: (...args) => mockAccessRoleFind(...args), findOne: (...args) => mockAccessRoleFindOne(...args) },
}));

const { assertAssignableAccessRoles, updateUserById } = require('../../../src/services/user.service');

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

  test('rejects roles that grant rights the actor does not have', async () => {
    const salesRole = {
      _id: 'e',
      isDefault: true,
      name: 'Receivable Clerk',
      menuAccessRolePermission: [{ menu: { menuId: 'JP-SALES' }, create: true, read: true, update: false, delete: true }],
    };
    const actorWith = (rights) => ({
      role: 'user',
      accessRole: [],
      mergedPermissions: [{ menu: { menuId: 'JP-SALES' }, ...rights }],
    });
    await expect(assign([salesRole], actorWith({ create: true, read: true }))).rejects.toMatchObject({ statusCode: 403 });
    await expect(assign([salesRole], actorWith({ create: true, read: true, delete: true }))).resolves.toBeUndefined();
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

describe('updateUserById last Super Admin guard', () => {
  const superRole = { id: 'sa', _id: 'sa', isDefault: true, name: 'Super Admin' };
  const makeUser = (accessRole = [superRole]) => ({ id: 'u1', role: 'user', site, accessRole, save: jest.fn() });

  beforeEach(() => {
    jest.clearAllMocks();
    mockAccessRoleFindOne.mockResolvedValue(superRole);
  });

  test('blocks deactivating the last active Super Admin', async () => {
    mockUserFindById.mockResolvedValue(makeUser());
    mockUserCount.mockResolvedValue(0);
    await expect(updateUserById('u1', { isActive: false }, site)).rejects.toMatchObject({ statusCode: 400 });
  });

  test('blocks removing the Super Admin role from the last Super Admin', async () => {
    mockUserFindById.mockResolvedValue(makeUser());
    mockUserCount.mockResolvedValue(0);
    await expect(updateUserById('u1', { accessRole: ['x'] }, site)).rejects.toMatchObject({ statusCode: 400 });
  });

  test('allows it when another active Super Admin exists', async () => {
    const user = makeUser();
    mockUserFindById.mockResolvedValue(user);
    mockUserCount.mockResolvedValue(1);
    await expect(updateUserById('u1', { isActive: false }, site)).resolves.toBe(user);
    expect(user.save).toHaveBeenCalled();
  });

  test('does not check anything for regular users or keeping the role', async () => {
    mockUserFindById.mockResolvedValue(makeUser([]));
    await expect(updateUserById('u1', { isActive: false }, site)).resolves.toBeDefined();
    mockUserFindById.mockResolvedValue(makeUser());
    await expect(updateUserById('u1', { accessRole: ['sa', 'x'] }, site)).resolves.toBeDefined();
    expect(mockUserCount).not.toHaveBeenCalled();
  });
});
