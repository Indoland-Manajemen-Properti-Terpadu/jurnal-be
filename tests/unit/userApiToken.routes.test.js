const express = require('express');
const request = require('supertest');

const siteId = '65f000000000000000000001';
const token = 'test-api-token';
const mockUser = { findById: jest.fn(), findOne: jest.fn(), isEmailTaken: jest.fn(), create: jest.fn() };
const mockSite = { findById: jest.fn(), exists: jest.fn() };
const mockAccessRole = { find: jest.fn() };

jest.mock('../../src/models', () => ({ User: mockUser, Site: mockSite, AccessRole: mockAccessRole }));
jest.mock('mongoose', () => ({ Types: { ObjectId: { isValid: (value) => /^[a-f0-9]{24}$/.test(value) } } }));
jest.mock('../../src/config/config', () => ({ env: 'test', apiToken: 'test-api-token', apiTokenAllowedIps: [] }));
jest.mock('../../src/config/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock('../../src/services/proappsUser.service', () => ({ listUsers: jest.fn(), getIdentity: jest.fn() }));
jest.mock('../../src/validations/custom.validation', () => {
  const actual = jest.requireActual('../../src/validations/custom.validation');
  return { ...actual, modelValidate: () => async (value) => value };
});

const mockUserService = require('../../src/services/user.service');

jest.mock('../../src/services', () => ({
  userService: mockUserService,
  tokenService: { revokeUserRefreshTokens: jest.fn() },
  menuService: {},
  rbacAuditLogService: {
    RBAC_AUDIT_ACTION: { USER_CREATE: 'user.create', USER_UPDATE: 'user.update' },
    summarizeUser: (user) => user && { email: user.email },
    record: jest.fn(),
  },
}));

const { rbacAuditLogService } = require('../../src/services');
const router = require('../../src/routes/v1/user.route');

const app = express();
app.use(express.json());
app.use('/v1/users', router);
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  return res.status(error.statusCode || 500).json({ message: error.message });
});

const asProapps = (req) => req.set('x-api-token', token).set('x-site-id', siteId).set('x-actor-name', 'Admin Pusat');

beforeEach(() => {
  jest.clearAllMocks();
  mockSite.exists.mockResolvedValue({ _id: siteId });
  mockSite.findById.mockResolvedValue({ _id: siteId });
  mockUser.findOne.mockResolvedValue(null);
  mockUser.isEmailTaken.mockResolvedValue(false);
  mockUser.create.mockImplementation(async (body) => ({ id: 'created-user', ...body }));
  mockAccessRole.find.mockResolvedValue([]);
});

test('the proapps token creates a user in its own site and the audit log names the proapps admin', async () => {
  const result = await asProapps(request(app).post('/v1/users'))
    .send({ source: 'manual', name: 'Staf', email: 'staf@example.com', password: 'Password1', accessRole: [] })
    .expect(201);
  expect(result.body).toMatchObject({ email: 'staf@example.com', site: siteId, role: 'user' });
  expect(rbacAuditLogService.record.mock.calls[0][0].req.user.name).toBe('ProApps: Admin Pusat');
});

test('the proapps token cannot edit a user of another site', async () => {
  mockUser.findById.mockResolvedValue({ id: 'x', site: '65f000000000000000000099', accessRole: [] });
  await asProapps(request(app).patch('/v1/users/65f000000000000000000010')).send({ isActive: false }).expect(404);
});

test('the proapps token still needs a valid site, and profile routes stay JWT only', async () => {
  await request(app).get('/v1/users').set('x-api-token', token).expect(400);
  await request(app).get('/v1/users').set('x-api-token', 'wrong').set('x-site-id', siteId).expect(401);
  await asProapps(request(app).get('/v1/users/me')).expect(403);
  await asProapps(request(app).get('/v1/users/get-id')).expect(403);
});
