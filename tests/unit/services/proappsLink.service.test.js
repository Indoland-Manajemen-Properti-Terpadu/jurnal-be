const mockUser = {
  findOne: jest.fn(),
  exists: jest.fn(),
  isEmailTaken: jest.fn(),
  create: jest.fn(),
  findById: jest.fn(),
};
const mockSite = { findById: jest.fn() };
jest.mock('../../../src/models', () => ({ User: mockUser, Site: mockSite, AccessRole: {} }));
jest.mock('../../../src/services/proappsUser.service', () => ({ getIdentity: jest.fn() }));
const proapps = require('../../../src/services/proappsUser.service');
const service = require('../../../src/services/user.service');

const site = '65f000000000000000000001';
const identity = { id: '42', name: 'Aldi', email: 'aldi@example.test', externalSiteId: '657126' };

beforeEach(() => {
  jest.clearAllMocks();
  mockSite.findById.mockResolvedValue({ external_site_id: '657126' });
  mockUser.findOne.mockResolvedValue(null);
  mockUser.isEmailTaken.mockResolvedValue(false);
  proapps.getIdentity.mockResolvedValue(identity);
});

test('resolves the selected identity on the server and preserves chosen roles', async () => {
  const result = await service.prepareUserSource(
    {
      source: 'proapps',
      proapps_user_id: '42',
      name: 'Forged',
      email: 'forged@example.test',
      accessRole: ['role'],
    },
    site
  );
  expect(result).toMatchObject({
    name: 'Aldi',
    email: 'aldi@example.test',
    accessRole: ['role'],
    proapps_linked: true,
    external_user_id: '42',
    external_site_id: '657126',
  });
  expect(result.password).toMatch(/[a-zA-Z]/);
  expect(result.password).toMatch(/\d/);
  expect(result).not.toHaveProperty('role');
  expect(result).not.toHaveProperty('source');
  expect(result).not.toHaveProperty('proapps_user_id');
  expect(proapps.getIdentity).toHaveBeenCalledWith(site, '42');
});

test('switching to manual clears the identity and retains only the manual profile', async () => {
  const body = await service.prepareUserSource(
    {
      source: 'manual',
      proapps_user_id: '42',
      name: 'Manual',
      email: 'manual@example.test',
      password: 'Password1',
    },
    site,
    { id: 'local', proapps_linked: true }
  );
  expect(body).toMatchObject({ name: 'Manual', email: 'manual@example.test', proapps_linked: false });
  expect(body.external_user_id).toBeUndefined();
  expect(body.external_site_id).toBeUndefined();
  expect(proapps.getIdentity).not.toHaveBeenCalled();
});

test('rejects an identity already linked to another account but allows editing its own account', async () => {
  mockUser.findOne.mockResolvedValue({ id: 'linked-user' });
  await expect(service.prepareUserSource({ source: 'proapps', proapps_user_id: '42' }, site)).rejects.toMatchObject({
    statusCode: 400,
  });
  await expect(
    service.prepareUserSource({ source: 'proapps', proapps_user_id: '42' }, site, { id: 'linked-user' })
  ).resolves.toMatchObject({ proapps_linked: true });
});

test('a linked user can be disabled even when ProApps is unavailable', async () => {
  const existing = { id: 'linked-user', proapps_linked: true, external_user_id: '42', name: 'Aldi', email: identity.email };
  await expect(
    service.prepareUserSource({ source: 'proapps', proapps_user_id: '42', isActive: false }, site, existing)
  ).resolves.toMatchObject({ isActive: false });
  expect(proapps.getIdentity).not.toHaveBeenCalled();
});

test('checks current site, explicit link and active status for the Accounting entry', async () => {
  mockUser.exists.mockResolvedValue({ _id: 'linked-user' });
  await expect(service.hasProappsAccess(site, '42', '657126')).resolves.toBe(true);
  expect(mockUser.exists).toHaveBeenCalledWith({
    site,
    external_user_id: '42',
    external_site_id: '657126',
    proapps_linked: true,
    isActive: { $ne: false },
  });
  mockUser.exists.mockResolvedValue(null);
  await expect(service.hasProappsAccess(site, '42', '657126')).resolves.toBe(false);
  mockUser.exists.mockClear();
  await expect(service.hasProappsAccess(site, '42', 'another-site')).resolves.toBe(false);
  expect(mockUser.exists).not.toHaveBeenCalled();
});

test.each([
  null,
  { proapps_linked: false },
  { proapps_linked: true, isActive: false },
  { proapps_linked: true, external_site_id: 'another-site' },
])('OAuth rejects unlinked or inactive accounts: %p', async (user) => {
  mockUser.findOne.mockResolvedValue(user);
  await expect(service.getLinkedOAuthUser({ externalUserId: '42', externalSiteId: '657126', site })).rejects.toMatchObject({
    statusCode: 403,
  });
  expect(mockUser.create).not.toHaveBeenCalled();
});

test('OAuth returns the existing account without creating a superadmin or changing its roles', async () => {
  const user = { id: 'local', proapps_linked: true, external_site_id: '657126', role: 'user', accessRole: ['clerk'] };
  mockUser.findOne.mockResolvedValue(user);
  await expect(service.getLinkedOAuthUser({ externalUserId: '42', externalSiteId: '657126', site })).resolves.toBe(user);
  expect(mockUser.findOne).toHaveBeenCalledWith({ external_user_id: '42', site });
  expect(mockUser.create).not.toHaveBeenCalled();
  expect(user.accessRole).toEqual(['clerk']);
});

test('manual and ProApps profiles both reject existing emails after normalization', async () => {
  mockUser.isEmailTaken.mockResolvedValue(true);
  await expect(service.createUser({ site, email: ' ALDI@example.test ' })).rejects.toMatchObject({
    statusCode: 400,
    message: 'Email sudah terdaftar sebagai pengguna Jurnal',
  });
  expect(mockUser.isEmailTaken).toHaveBeenCalledWith('aldi@example.test');
  expect(mockUser.create).not.toHaveBeenCalled();
});
