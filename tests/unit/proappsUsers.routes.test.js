const express = require('express');
const request = require('supertest');

const siteId = '65f000000000000000000001';
const mockUser = {
  findById: jest.fn(),
  findOne: jest.fn(),
  exists: jest.fn(),
  isEmailTaken: jest.fn(),
  create: jest.fn(),
};
const mockSite = { findById: jest.fn(), exists: jest.fn() };
jest.mock('../../src/models', () => ({ User: mockUser, Site: mockSite, AccessRole: {} }));
jest.mock('mongoose', () => ({ Types: { ObjectId: { isValid: (value) => /^[a-f0-9]{24}$/.test(value) } } }));
jest.mock('../../src/config/config', () => ({
  env: 'test',
  apiToken: 'test-api-token',
  apiTokenAllowedIps: [],
  oauth: {
    providerUrl: 'https://proapps.example.com',
    clientId: 'client-id',
    clientSecret: 'test-client-secret',
    redirectUri: 'https://jurnal.example.com/callback',
  },
}));
jest.mock('../../src/config/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock('../../src/services/proappsUser.service', () => ({ listUsers: jest.fn(), getIdentity: jest.fn() }));
const mockUserService = require('../../src/services/user.service');

jest.mock('../../src/middlewares/auth', () => () => (req, res, next) => {
  if (!req.headers['x-test-right']) return res.sendStatus(401);
  req.user = {
    id: 'actor',
    role: 'user',
    mergedPermissions: [
      {
        menu: { menuId: 'JP-SETT-UM' },
        [req.headers['x-test-right']]: true,
      },
    ],
  };
  req.site = { id: '65f000000000000000000001' };
  return next();
});
jest.mock('../../src/services', () => ({
  userService: mockUserService,
  tokenService: { revokeUserRefreshTokens: jest.fn() },
  menuService: {},
  rbacAuditLogService: {
    RBAC_AUDIT_ACTION: {},
    summarizeUser: (user) => user && { email: user.email },
    record: jest.fn(),
  },
}));

const proapps = require('../../src/services/proappsUser.service');
const router = require('../../src/routes/v1/user.route');
const authRouter = require('../../src/routes/v1/auth.route');
const config = require('../../src/config/config');

const app = express();
app.use(express.json());
app.use('/v1/users', router);
app.use('/v1/auth', authRouter);
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  return res.status(error.statusCode || 500).json({ message: error.message });
});

beforeEach(() => {
  jest.clearAllMocks();
  mockSite.findById.mockResolvedValue({ external_site_id: '657126' });
  mockSite.exists.mockResolvedValue({ _id: siteId });
  mockUser.findOne.mockResolvedValue(null);
  mockUser.isEmailTaken.mockResolvedValue(false);
  mockUser.create.mockImplementation(async (body) => ({ id: 'created-user', ...body }));
  proapps.getIdentity.mockResolvedValue({ id: '42', name: 'Aldi', email: 'aldi@example.com', externalSiteId: '657126' });
});

test('the dropdown requires user-management read access and forwards only validated search parameters', async () => {
  proapps.listUsers.mockResolvedValue({ results: [{ id: '42', name: 'Aldi', email: 'aldi@example.com' }] });
  await request(app).get('/v1/users/proapps').expect(401);
  await request(app).get('/v1/users/proapps').set('x-test-right', 'update').expect(403);
  const result = await request(app).get('/v1/users/proapps?search=Aldi&limit=20').set('x-test-right', 'read').expect(200);
  expect(result.body.data.results[0].name).toBe('Aldi');
  expect(proapps.listUsers).toHaveBeenCalledWith(siteId, { search: 'Aldi', limit: 20 });
  await request(app).get('/v1/users/proapps?limit=101').set('x-test-right', 'read').expect(400);
});

test('create from ProApps uses the server profile and leaves roles under existing permission checks', async () => {
  const result = await request(app)
    .post('/v1/users')
    .set('x-test-right', 'create')
    .send({
      source: 'proapps',
      proapps_user_id: '42',
      name: 'Spoofed',
      email: 'spoofed@example.com',
      accessRole: [],
    })
    .expect(201);
  expect(result.body).toMatchObject({
    name: 'Aldi',
    email: 'aldi@example.com',
    role: 'user',
    site: siteId,
    external_user_id: '42',
    external_site_id: '657126',
    proapps_linked: true,
  });
  await request(app)
    .post('/v1/users')
    .set('x-test-right', 'read')
    .send({
      source: 'proapps',
      proapps_user_id: '42',
      accessRole: [],
    })
    .expect(403);
});

test('manual creation clears stale selections and rejects missing fields, invalid email and duplicates', async () => {
  await request(app).post('/v1/users').set('x-test-right', 'create').send({}).expect(400);
  await request(app)
    .post('/v1/users')
    .set('x-test-right', 'create')
    .send({
      name: 'Manual',
      email: 'invalid',
      password: 'Password1',
    })
    .expect(400);
  const body = { source: 'manual', name: 'Manual', email: 'manual@example.com', password: 'Password1', accessRole: [] };
  const result = await request(app)
    .post('/v1/users')
    .set('x-test-right', 'create')
    .send({ ...body, proapps_user_id: '42' })
    .expect(201);
  expect(result.body.proapps_linked).toBe(false);
  expect(result.body.external_user_id).toBeUndefined();
  mockUser.isEmailTaken.mockResolvedValue(true);
  await request(app).post('/v1/users').set('x-test-right', 'create').send(body).expect(400);
  await request(app)
    .post('/v1/users')
    .set('x-test-right', 'create')
    .send({ source: 'proapps', proapps_user_id: '42', accessRole: [] })
    .expect(400);
});

test('edit can explicitly link and unlink the same-site user, but cannot select another company account', async () => {
  const user = { id: 'target', name: 'Manual', email: 'manual@example.com', site: siteId, save: jest.fn(), accessRole: [] };
  mockUser.findById.mockResolvedValue(user);
  await request(app)
    .patch('/v1/users/65f000000000000000000010')
    .set('x-test-right', 'update')
    .send({ source: 'proapps', proapps_user_id: '42' })
    .expect(200);
  expect(user).toMatchObject({ name: 'Aldi', proapps_linked: true, external_user_id: '42' });
  await request(app)
    .patch('/v1/users/65f000000000000000000010')
    .set('x-test-right', 'update')
    .send({ source: 'manual', name: 'Manual', email: 'manual@example.com' })
    .expect(200);
  expect(user.proapps_linked).toBe(false);
  expect(user.external_user_id).toBeUndefined();
  mockUser.findById.mockResolvedValue({ ...user, site: '65f000000000000000000099' });
  await request(app)
    .patch('/v1/users/65f000000000000000000010')
    .set('x-test-right', 'update')
    .send({ source: 'proapps', proapps_user_id: '42' })
    .expect(404);
});

test('the access probe requires the service token and a site; it does not expose profile data', async () => {
  const url = '/v1/users/proapps-access?external_user_id=42&external_site_id=657126';
  await request(app).get(url).expect(401);
  await request(app).get(url).set('x-api-token', 'test-api-token').expect(400);
  mockUser.exists.mockResolvedValue({ _id: 'linked-user' });
  const result = await request(app).get(url).set('x-api-token', 'test-api-token').set('x-site-id', siteId).expect(200);
  expect(result.body.data).toEqual({ allowed: true });
  mockUser.exists.mockResolvedValue(null);
  const unlinked = await request(app).get(url).set('x-api-token', 'test-api-token').set('x-site-id', siteId).expect(200);
  expect(unlinked.body.data).toEqual({ allowed: false });
});

test('OAuth browser configuration exposes no secret and refuses incomplete configuration', async () => {
  const response = await request(app).get('/v1/auth/oauth/config').expect(200);
  expect(response.body.data).toEqual({
    providerUrl: 'https://proapps.example.com',
    clientId: 'client-id',
    redirectUri: 'https://jurnal.example.com/callback',
  });
  expect(JSON.stringify(response.body)).not.toContain('test-client-secret');
  const originalSecret = config.oauth.clientSecret;
  config.oauth.clientSecret = '';
  await request(app).get('/v1/auth/oauth/config').expect(503);
  config.oauth.clientSecret = originalSecret;
  await request(app).post('/v1/auth/oauth/exchange').send({}).expect(400);
});
