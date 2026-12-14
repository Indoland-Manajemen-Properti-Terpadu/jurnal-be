/* eslint-disable jest/no-standalone-expect */
jest.mock('mongoose', () => ({
  Types: {
    ObjectId: function ObjectId(value) {
      this.value = String(value);
      this.toString = () => this.value;
    },
  },
  connection: { db: { collection: jest.fn() } },
  startSession: jest.fn(),
}));
jest.mock('../../../src/modules/transactionReset/transactionReset.model', () => ({
  TransactionResetLog: { create: jest.fn() },
}));
jest.mock('../../../src/services/site.service', () => ({ initSiteDefaults: jest.fn() }));
jest.mock('../../../src/modules/account/account.service', () => ({ migrateAccount: jest.fn() }));
jest.mock('../../../src/config/logger', () => ({ warn: jest.fn() }));

const mongoose = require('mongoose');
const { TransactionResetLog } = require('../../../src/modules/transactionReset/transactionReset.model');
const siteService = require('../../../src/services/site.service');
const accountService = require('../../../src/modules/account/account.service');
const { resetSite } = require('../../../src/modules/siteReset/siteReset.service');
const { buildFactoryDeletePlan } = require('../../../src/modules/siteReset/siteReset.rules');
const { ACCESS_ROLE_DEFAULT } = require('../../../src/constant/roles');
const logger = require('../../../src/config/logger');

const SITE = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const OTHER = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const USER = 'cccccccccccccccccccccccc';
const actor = { _id: USER, role: 'superadmin', site: SITE };
let session;
let rows;
let failAt;
let failSeed;
let failAudit;
let committed;
let aborted;

const same = (a, b) => String(a) === String(b);
const matches = (row, filter) =>
  Object.entries(filter).every(([key, value]) => {
    if (key === '$or') return value.some((part) => matches(row, part));
    const actual = row[key];
    if (value && value.$regex) return String(actual).startsWith(value.$regex.slice(1));
    if (value && value.$ne !== undefined) return !same(actual, value.$ne);
    if (value && value.$in) return [].concat(actual || []).some((item) => value.$in.some((allowed) => same(item, allowed)));
    if (value && value.$nin)
      return ![].concat(actual || []).some((item) => value.$nin.some((excluded) => same(item, excluded)));
    return [].concat(actual || []).some((item) => same(item, value));
  });
const data = (name) => rows[name] || [];

beforeEach(() => {
  jest.clearAllMocks();
  failAt = null;
  failSeed = false;
  failAudit = false;
  committed = false;
  aborted = false;
  rows = {};
  buildFactoryDeletePlan(SITE).forEach(({ collection }) => {
    rows[collection] = ['purchasesequences', 'assetreportcounters'].includes(collection)
      ? [{ _id: `${SITE}:2026` }, { _id: `${OTHER}:2026` }]
      : [{ site: SITE, _id: `old-${collection}` }, { site: SITE, deleted: true }, { site: OTHER }];
  });
  rows.sites = [{ _id: SITE, name: 'Keep Site', accessKey: 'keep' }, { _id: OTHER }];
  rows.users = [
    { _id: USER, site: SITE, role: 'superadmin', name: 'Keep Admin', accessRole: ['custom-a'] },
    { _id: 'other-user', site: SITE },
    { _id: 'deleted-user', site: SITE, deleted: true },
    { _id: 'other-site-user', site: OTHER, accessRole: ['custom-b'] },
  ];
  rows.tokens = [{ user: USER }, { user: 'other-user' }, { user: 'deleted-user' }, { user: 'other-site-user' }];
  rows.accessroles = [
    {
      _id: 'default',
      name: ACCESS_ROLE_DEFAULT.SUPERADMIN,
      isDefault: true,
      menuAccessRolePermission: ['default-permission'],
    },
    { _id: 'custom-a', site: SITE, isDefault: false, menuAccessRolePermission: ['own-permission', 'shared-permission'] },
    { _id: 'custom-b', site: OTHER, isDefault: false, menuAccessRolePermission: ['other-permission', 'shared-permission'] },
  ];
  rows.menuaccessrolepermissions = [
    { _id: 'own-permission' },
    { _id: 'shared-permission' },
    { _id: 'other-permission' },
    { _id: 'default-permission' },
  ];
  rows.transactionresetlogs = [{ site: SITE, oldAudit: true }];
  rows.rbacauditlogs = [{ site: SITE }];
  rows.contactcounters = [{ _id: '20261214', seq: 99 }];
  session = {
    withTransaction: jest.fn(async (work) => {
      const snapshot = JSON.parse(JSON.stringify(rows));
      try {
        await work();
        committed = true;
      } catch (error) {
        rows = snapshot;
        aborted = true;
        throw error;
      }
    }),
    endSession: jest.fn(),
  };
  mongoose.startSession.mockResolvedValue(session);
  mongoose.connection.db.collection.mockImplementation((name) => ({
    findOne: jest.fn(async (filter, options) => {
      expect(options.session).toBe(session);
      return data(name).find((row) => matches(row, filter));
    }),
    find: jest.fn((filter, options) => {
      expect(options.session).toBe(session);
      return { toArray: async () => data(name).filter((row) => matches(row, filter)) };
    }),
    deleteMany: jest.fn(async (filter, options) => {
      expect(options.session).toBe(session);
      if (name === failAt) throw new Error('delete failed');
      const before = data(name);
      rows[name] = before.filter((row) => !matches(row, filter));
      return { deletedCount: before.length - rows[name].length };
    }),
    updateOne: jest.fn(async (filter, update, options) => {
      expect(options.session).toBe(session);
      const found = data(name).find((row) => matches(row, filter));
      if (found) Object.assign(found, update.$set);
      return { matchedCount: found ? 1 : 0 };
    }),
  }));
  accountService.migrateAccount.mockImplementation(async (site, seedSession) => {
    expect(String(site)).toBe(SITE);
    expect(seedSession).toBe(session);
    rows.accounts.push({ site: SITE, _id: 'default-account', amount: 0 });
  });
  siteService.initSiteDefaults.mockImplementation(async (site, seedSession) => {
    expect(String(site)).toBe(SITE);
    expect(seedSession).toBe(session);
    rows.products.push({ site: SITE, _id: 'default-product' });
    if (failSeed) throw new Error('seed failed');
  });
  TransactionResetLog.create.mockImplementation(async (docs, options) => {
    expect(options.session).toBe(session);
    if (failAudit) throw new Error('audit failed');
    expect(docs[0]).toMatchObject({ mode: 'SITE', defaultsCreated: true });
  });
});

test('deletes transactions and all tenant masters, recreates defaults, retains actor, shared catalogs and other sites', async () => {
  const result = await resetSite(actor, 'RESET SITE');
  expect(committed).toBe(true);
  expect(rows.accounts).toEqual([{ site: OTHER }, { site: SITE, _id: 'default-account', amount: 0 }]);
  expect(rows.products).toEqual([{ site: OTHER }, { site: SITE, _id: 'default-product' }]);
  expect(rows.contacts).toEqual([{ site: OTHER }]);
  expect(rows.approvalrules).toEqual([{ site: OTHER }]);
  expect(rows.companyprofiles).toEqual([{ site: OTHER }]);
  expect(rows.importbatches).toEqual([{ site: OTHER }]);
  expect(rows.users.map((item) => item._id)).toEqual([USER, 'other-site-user']);
  expect(rows.users[0]).toMatchObject({ name: 'Keep Admin', accessRole: ['default'] });
  expect(rows.tokens).toEqual([{ user: USER }, { user: 'other-site-user' }]);
  expect(rows.accessroles.map((item) => item._id)).toEqual(['default', 'custom-b']);
  expect(rows.menuaccessrolepermissions.map((item) => item._id)).toEqual([
    'shared-permission',
    'other-permission',
    'default-permission',
  ]);
  expect(rows.sites[0]).toMatchObject({ _id: SITE, name: 'Keep Site', accessKey: 'keep' });
  expect(rows.contactcounters).toEqual([{ _id: '20261214', seq: 99 }]);
  expect(rows.transactionresetlogs).toEqual([{ site: SITE, oldAudit: true }]);
  expect(rows.rbacauditlogs).toEqual([{ site: SITE }]);
  expect(result).toMatchObject({
    site: SITE,
    mode: 'SITE',
    defaultsCreated: true,
    deletedCounts: { users: 2, accessroles: 1, contacts: 2, accounts: 2 },
  });
  expect(accountService.migrateAccount.mock.invocationCallOrder[0]).toBeLessThan(
    siteService.initSiteDefaults.mock.invocationCallOrder[0]
  );
  expect(logger.warn).toHaveBeenCalledTimes(1);
  expect(session.endSession).toHaveBeenCalled();
});

test.each(['write', 'seed', 'audit'])(
  'rolls back all deletions, actor changes and newly seeded data on %s failure',
  async (failure) => {
    const snapshot = JSON.parse(JSON.stringify(rows));
    if (failure === 'write') failAt = 'contacts';
    if (failure === 'seed') failSeed = true;
    if (failure === 'audit') failAudit = true;
    await expect(resetSite(actor, 'RESET SITE')).rejects.toThrow('failed');
    expect(committed).toBe(false);
    expect(aborted).toBe(true);
    expect(rows).toEqual(snapshot);
    expect(logger.warn).not.toHaveBeenCalled();
    expect(session.endSession).toHaveBeenCalled();
  }
);

test.each(['site', 'defaultRole', 'actor', 'crossSiteRole'])('fails closed for invalid %s', async (invalid) => {
  let status = 409;
  if (invalid === 'site') {
    rows.sites = [];
    status = 404;
  }
  if (invalid === 'defaultRole') rows.accessroles = rows.accessroles.filter((role) => !role.isDefault);
  if (invalid === 'actor') {
    rows.users = rows.users.filter((item) => item._id !== USER);
    status = 403;
  }
  if (invalid === 'crossSiteRole') rows.users[3].accessRole.push('custom-a');
  const snapshot = JSON.parse(JSON.stringify(rows));
  await expect(resetSite(actor, 'RESET SITE')).rejects.toMatchObject({ statusCode: status });
  expect(rows).toEqual(snapshot);
  expect(accountService.migrateAccount).not.toHaveBeenCalled();
});

test.each(['RESET TRANSACTIONS', '', undefined])(
  'rejects confirmation %s before opening a session',
  async (confirmation) => {
    await expect(resetSite(actor, confirmation)).rejects.toMatchObject({ statusCode: 400 });
    expect(mongoose.startSession).not.toHaveBeenCalled();
  }
);

test('refuses unpopulated role IDs without trusted default role metadata', async () => {
  await expect(resetSite({ ...actor, role: 'user', accessRole: ['default'] }, 'RESET SITE')).rejects.toMatchObject({
    statusCode: 403,
  });
  expect(mongoose.startSession).not.toHaveBeenCalled();
});

test('repeated factory reset replaces defaults rather than accumulating them', async () => {
  await resetSite(actor, 'RESET SITE');
  await resetSite(actor, 'RESET SITE');
  expect(rows.accounts.filter((item) => item.site === SITE)).toHaveLength(1);
  expect(rows.products.filter((item) => item.site === SITE)).toHaveLength(1);
});

test('accepts the default site Super Admin without changing their legacy role field', async () => {
  rows.users[0].role = 'user';
  rows.users[0].accessRole = ['default', 'custom-a'];
  const user = { ...actor, role: 'user', accessRole: [rows.accessroles[0]] };
  await expect(resetSite(user, 'RESET SITE')).resolves.toMatchObject({ mode: 'SITE' });
  expect(rows.users[0]).toMatchObject({ role: 'user', accessRole: ['default'] });
  expect(committed).toBe(true);
});

test.each(['revoked', 'inactive', 'wrong-default-role'])(
  'rolls back when the authenticated default Super Admin is now %s',
  async (reason) => {
    const user = { ...actor, role: 'user', accessRole: [{ isDefault: true, name: 'Super Admin' }] };
    rows.users[0].role = 'user';
    rows.users[0].accessRole = reason === 'wrong-default-role' ? ['different-default'] : ['default'];
    if (reason === 'revoked') rows.users[0].accessRole = ['custom-a'];
    if (reason === 'inactive') rows.users[0].isActive = false;
    const snapshot = JSON.parse(JSON.stringify(rows));
    await expect(resetSite(user, 'RESET SITE')).rejects.toMatchObject({ statusCode: 403 });
    expect(rows).toEqual(snapshot);
    expect(accountService.migrateAccount).not.toHaveBeenCalled();
  }
);
