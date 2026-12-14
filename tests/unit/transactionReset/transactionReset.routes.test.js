jest.mock('../../../src/middlewares/apiTokenAuth', () => () => (req, res, next) => next());
jest.mock('../../../src/middlewares/auth', () => () => (req, res, next) => {
  if (!req.user) return res.sendStatus(401);
  return next();
});
jest.mock('../../../src/modules/transactionReset/transactionReset.service', () => ({ resetTransactions: jest.fn() }));
jest.mock('../../../src/modules/siteReset/siteReset.service', () => ({ resetSite: jest.fn() }));
jest.mock(
  '../../../src/modules/setting/setting.controller',
  () => new Proxy({}, { get: () => (req, res) => res.sendStatus(200) })
);
const express = require('express');
const request = require('supertest');
const service = require('../../../src/modules/transactionReset/transactionReset.service');
const factoryService = require('../../../src/modules/siteReset/siteReset.service');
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
const confirmationFor = (factory) => (factory ? 'RESET SITE' : 'RESET TRANSACTIONS');
const serviceFor = (factory) => (factory ? factoryService.resetSite : service.resetTransactions);
const invoke = (app, factory) =>
  factory ? request(app).post('/v1/dev/reset-data') : request(app).delete('/v1/settings/transactions');

beforeEach(() => {
  jest.clearAllMocks();
  service.resetTransactions.mockResolvedValue({ site: SITE, deletedCounts: {}, accountsReset: 2, numberFormatsReset: 1 });
  factoryService.resetSite.mockResolvedValue({ site: SITE, mode: 'SITE', deletedCounts: {}, defaultsCreated: true });
});

describe.each([false, true])('reset route (factory=%s)', (factory) => {
  test('refuses the other reset confirmation to avoid accidentally changing scope', async () => {
    const result = await invoke(appFor({ role: 'superadmin' }), factory).send({ confirmation: confirmationFor(!factory) });
    expect(result.status).toBe(400);
    expect(service.resetTransactions).not.toHaveBeenCalled();
    expect(factoryService.resetSite).not.toHaveBeenCalled();
  });
  test('requires login', async () => {
    expect((await invoke(appFor(null), factory).send({ confirmation: confirmationFor(factory) })).status).toBe(401);
    expect(serviceFor(factory)).not.toHaveBeenCalled();
  });
  test('refuses admin even with delete permission', async () => {
    const user = {
      role: 'admin',
      mergedPermissions: [
        { menu: { menuId: factory ? MENU.SETTING_SITE_RESET : MENU.SETTING_TRANSACTION_RESET }, delete: true },
      ],
    };
    expect((await invoke(appFor(user), factory).send({ confirmation: confirmationFor(factory) })).status).toBe(403);
    expect(serviceFor(factory)).not.toHaveBeenCalled();
  });
  test('accepts the real default site Super Admin with reset delete permission', async () => {
    const user = {
      role: 'user',
      site: SITE,
      accessRole: [{ isDefault: true, name: 'Super Admin' }],
      mergedPermissions: [
        { menu: { menuId: factory ? MENU.SETTING_SITE_RESET : MENU.SETTING_TRANSACTION_RESET }, delete: true },
      ],
    };
    expect((await invoke(appFor(user), factory).send({ confirmation: confirmationFor(factory) })).status).toBe(200);
    expect(serviceFor(factory)).toHaveBeenCalledWith(user, confirmationFor(factory));
  });
  test('still requires menu permission for default site Super Admin', async () => {
    const user = { role: 'user', accessRole: [{ isDefault: true, name: 'Super Admin' }] };
    const result = await invoke(appFor(user), factory).send({ confirmation: confirmationFor(factory) });
    expect(result.status).toBe(403);
    expect(result.body.message).toBe('Forbidden Access Role');
    expect(serviceFor(factory)).not.toHaveBeenCalled();
  });
  test('refuses a custom role named Super Admin even with reset delete permission', async () => {
    const user = {
      role: 'user',
      accessRole: [{ isDefault: false, name: 'Super Admin' }],
      mergedPermissions: [
        { menu: { menuId: factory ? MENU.SETTING_SITE_RESET : MENU.SETTING_TRANSACTION_RESET }, delete: true },
      ],
    };
    expect((await invoke(appFor(user), factory).send({ confirmation: confirmationFor(factory) })).status).toBe(403);
    expect(serviceFor(factory)).not.toHaveBeenCalled();
  });
  test('refuses API principals even if marked superadmin', async () => {
    expect(
      (
        await invoke(appFor({ role: 'superadmin', isApiToken: true }), factory).send({
          confirmation: confirmationFor(factory),
        })
      ).status
    ).toBe(403);
    expect(serviceFor(factory)).not.toHaveBeenCalled();
  });
  test.each([{}, { confirmation: 'yes' }, { confirmation: 'RESET TRANSACTIONS', site: 'another-site' }])(
    'rejects invalid body %j',
    async (body) => {
      expect((await invoke(appFor({ role: 'superadmin' }), factory).send(body)).status).toBe(400);
      expect(serviceFor(factory)).not.toHaveBeenCalled();
    }
  );
  test('rejects a site override in the query', async () => {
    expect(
      (
        await invoke(appFor({ role: 'superadmin' }), factory)
          .query({ site: 'another' })
          .send({ confirmation: confirmationFor(factory) })
      ).status
    ).toBe(400);
    expect(serviceFor(factory)).not.toHaveBeenCalled();
  });
  test('passes only the authenticated user and confirmation to the service', async () => {
    const user = { role: 'superadmin', site: { _id: SITE } };
    const result = await invoke(appFor(user), factory).send({ confirmation: confirmationFor(factory) });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ code: 200, data: { site: SITE } });
    const expected = factory ? { mode: 'SITE', defaultsCreated: true } : { accountsReset: 2 };
    expect(result.body.data).toMatchObject(expected);
    expect(serviceFor(factory)).toHaveBeenCalledWith(user, confirmationFor(factory));
    expect(factory ? service.resetTransactions : factoryService.resetSite).not.toHaveBeenCalled();
  });
});

test.each([SITE, { _id: SITE }, { id: SITE }, { toHexString: () => SITE, id: Buffer.from(SITE) }])(
  'supports an authenticated site value %j',
  (site) => {
    expect(getResetSite({ role: 'superadmin', site }, 'RESET TRANSACTIONS')).toBe(SITE);
  }
);

test('development factory reset declares its own delete permission', () => {
  const { route } = devRoutes.stack.find((layer) => layer.route?.path === '/reset-data');
  const guards = route.stack.map((layer) => layer.handle.menuAccess).filter(Boolean);
  expect(guards).toEqual([{ menuIds: [MENU.SETTING_SITE_RESET], method: 'delete' }]);
});
