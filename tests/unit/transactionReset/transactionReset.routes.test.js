jest.mock('../../../src/middlewares/apiTokenAuth', () => () => (req, res, next) => next());
jest.mock('../../../src/middlewares/auth', () => () => (req, res, next) => {
  if (!req.user) return res.sendStatus(401);
  return next();
});
jest.mock('../../../src/modules/transactionReset/transactionReset.service', () => ({ resetTransactions: jest.fn() }));
jest.mock(
  '../../../src/modules/setting/setting.controller',
  () => new Proxy({}, { get: () => (req, res) => res.sendStatus(200) })
);
const express = require('express');
const request = require('supertest');
const service = require('../../../src/modules/transactionReset/transactionReset.service');
const settingRoutes = require('../../../src/modules/setting/setting.routes');
const devRoutes = require('../../../src/routes/v1/dev.route');
const { MENU } = require('../../../src/constant/roles');
const { getResetSite } = require('../../../src/modules/transactionReset/transactionReset.rules');

const SITE = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const appFor = (user) => {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.user = user;
    req.site = 'untrusted';
    next();
  });
  app.use('/v1/settings', settingRoutes);
  app.use('/v1/dev', devRoutes);
  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ message: error.message }));
  return app;
};
const invoke = (app, legacy) =>
  legacy ? request(app).post('/v1/dev/reset-data') : request(app).delete('/v1/settings/transactions');

beforeEach(() => {
  jest.clearAllMocks();
  service.resetTransactions.mockResolvedValue({ site: SITE, deletedCounts: {}, accountsReset: 2, numberFormatsReset: 1 });
});

describe.each([false, true])('reset route (legacy=%s)', (legacy) => {
  test('requires login', async () => {
    expect((await invoke(appFor(null), legacy).send({ confirmation: 'RESET TRANSACTIONS' })).status).toBe(401);
    expect(service.resetTransactions).not.toHaveBeenCalled();
  });
  test('refuses admin even with delete permission', async () => {
    const user = { role: 'admin', mergedPermissions: [{ menu: { menuId: MENU.SETTING_TRANSACTION_RESET }, delete: true }] };
    expect((await invoke(appFor(user), legacy).send({ confirmation: 'RESET TRANSACTIONS' })).status).toBe(403);
    expect(service.resetTransactions).not.toHaveBeenCalled();
  });
  test('refuses API principals even if marked superadmin', async () => {
    expect(
      (await invoke(appFor({ role: 'superadmin', isApiToken: true }), legacy).send({ confirmation: 'RESET TRANSACTIONS' }))
        .status
    ).toBe(403);
    expect(service.resetTransactions).not.toHaveBeenCalled();
  });
  test.each([{}, { confirmation: 'yes' }, { confirmation: 'RESET TRANSACTIONS', site: 'another-site' }])(
    'rejects invalid body %j',
    async (body) => {
      expect((await invoke(appFor({ role: 'superadmin' }), legacy).send(body)).status).toBe(400);
      expect(service.resetTransactions).not.toHaveBeenCalled();
    }
  );
  test('rejects a site override in the query', async () => {
    expect(
      (
        await invoke(appFor({ role: 'superadmin' }), legacy)
          .query({ site: 'another' })
          .send({ confirmation: 'RESET TRANSACTIONS' })
      ).status
    ).toBe(400);
    expect(service.resetTransactions).not.toHaveBeenCalled();
  });
  test('passes only the authenticated user and confirmation to the service', async () => {
    const user = { role: 'superadmin', site: { _id: SITE } };
    const result = await invoke(appFor(user), legacy).send({ confirmation: 'RESET TRANSACTIONS' });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ code: 200, data: { site: SITE, accountsReset: 2 } });
    expect(service.resetTransactions).toHaveBeenCalledWith(user, 'RESET TRANSACTIONS');
  });
});

test.each([SITE, { _id: SITE }, { id: SITE }, { toHexString: () => SITE, id: Buffer.from(SITE) }])(
  'supports an authenticated site value %j',
  (site) => {
    expect(getResetSite({ role: 'superadmin', site }, 'RESET TRANSACTIONS')).toBe(SITE);
  }
);
