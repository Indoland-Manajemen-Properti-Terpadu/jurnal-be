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
jest.mock('../../../src/config/logger', () => ({ warn: jest.fn() }));

const mongoose = require('mongoose');
const { TransactionResetLog } = require('../../../src/modules/transactionReset/transactionReset.model');
const { resetTransactions } = require('../../../src/modules/transactionReset/transactionReset.service');
const { buildDeletePlan } = require('../../../src/modules/transactionReset/transactionReset.rules');
const logger = require('../../../src/config/logger');

const SITE = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const OTHER_SITE = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const USER = 'cccccccccccccccccccccccc';
const actor = { _id: USER, site: { _id: SITE }, role: 'superadmin' };
let session;
let collections;
let committed;
let aborted;
let failAt;
let failAudit;

const matches = (document, filter) =>
  Object.entries(filter).every(([key, value]) => {
    if (value && value.$regex) return String(document[key]).startsWith(value.$regex.slice(1));
    return String(document[key]) === String(value);
  });
const documents = (name) => collections[name] || [];

beforeEach(() => {
  jest.clearAllMocks();
  committed = false;
  aborted = false;
  failAt = null;
  failAudit = false;
  collections = {
    sites: [{ _id: SITE }, { _id: OTHER_SITE }],
    accounts: [
      {
        site: SITE,
        amount: 100,
        debit: 80,
        credit: 20,
        journals: ['old'],
        isLocked: true,
        subAccount: ['child'],
        isArchived: true,
      },
      { site: SITE, amount: -30, debit: 0, credit: 30, deleted: true },
      { site: OTHER_SITE, amount: 200 },
    ],
    numberformats: [
      { site: SITE, startNumber: 10, currentNumber: 99, prefix: 'PO' },
      { site: OTHER_SITE, currentNumber: 99 },
    ],
    contacts: [{ site: SITE, name: 'untouched' }],
    products: [{ site: SITE, name: 'untouched' }],
    approvalrules: [{ site: SITE }],
    approvalgrants: [{ site: SITE }],
    paymentmethods: [{ site: SITE }],
    accountmappings: [{ site: SITE }],
    users: [{ site: SITE }],
    transactionresetlogs: [{ site: SITE }],
    importbatches: [
      { site: SITE, kind: 'ACCOUNT' },
      { site: SITE, kind: 'JOURNAL' },
      { site: OTHER_SITE, kind: 'JOURNAL' },
    ],
  };
  buildDeletePlan(SITE).forEach(({ collection }) => {
    if (collection === 'importbatches') return;
    collections[collection] =
      collection === 'purchasesequences' || collection === 'assetreportcounters'
        ? [{ _id: `${SITE}:2026` }, { _id: `${OTHER_SITE}:2026` }, { _id: `${SITE}1:2026` }]
        : [{ site: SITE }, { site: SITE, deleted: true }, { site: OTHER_SITE }];
  });
  session = {
    withTransaction: jest.fn(async (work) => {
      const before = JSON.parse(JSON.stringify(collections));
      try {
        await work();
        committed = true;
      } catch (error) {
        collections = before;
        aborted = true;
        throw error;
      }
    }),
    endSession: jest.fn(),
  };
  mongoose.startSession.mockResolvedValue(session);
  mongoose.connection.db.collection.mockImplementation((name) => ({
    deleteMany: jest.fn(async (filter, options) => {
      expect(options.session).toBe(session);
      if (name === failAt) throw new Error('write failed');
      const before = documents(name);
      const removed = before.filter((row) => matches(row, filter));
      collections[name] = before.filter((row) => !matches(row, filter));
      return { deletedCount: removed.length };
    }),
    updateOne: jest.fn(async (filter, update, options) => {
      expect(options.session).toBe(session);
      return { matchedCount: documents(name).filter((row) => matches(row, filter)).length };
    }),
    updateMany: jest.fn(async (filter, update, options) => {
      expect(options.session).toBe(session);
      const rows = documents(name).filter((row) => matches(row, filter));
      rows.forEach((row) =>
        Object.assign(row, Array.isArray(update) ? { currentNumber: row.startNumber || 1 } : update.$set)
      );
      return { matchedCount: rows.length };
    }),
  }));
  TransactionResetLog.create.mockImplementation(async (rows, options) => {
    expect(options.session).toBe(session);
    if (failAudit) throw new Error('audit failed');
  });
});

test('resets the complete transaction allowlist including archived data, preserves other sites and masters', async () => {
  const masters = JSON.parse(
    JSON.stringify({
      contacts: collections.contacts,
      products: collections.products,
      approvalrules: collections.approvalrules,
      approvalgrants: collections.approvalgrants,
      paymentmethods: collections.paymentmethods,
      accountmappings: collections.accountmappings,
      users: collections.users,
      transactionresetlogs: collections.transactionresetlogs,
    })
  );
  const result = await resetTransactions(actor, 'RESET TRANSACTIONS');
  expect(committed).toBe(true);
  buildDeletePlan(SITE).forEach(({ collection, filter }) => {
    expect(documents(collection).some((row) => matches(row, filter))).toBe(false);
    expect(documents(collection).length).toBeGreaterThan(0);
  });
  Object.entries(masters).forEach(([key, value]) => expect(collections[key]).toEqual(value));
  expect(collections.accounts[0]).toEqual(
    expect.objectContaining({
      amount: 0,
      debit: 0,
      credit: 0,
      isLocked: false,
      journals: [],
      subAccount: ['child'],
      isArchived: true,
    })
  );
  expect(collections.accounts[1]).toEqual(expect.objectContaining({ amount: 0, deleted: true }));
  expect(collections.accounts[2]).toEqual({ site: OTHER_SITE, amount: 200 });
  expect(collections.numberformats).toEqual([
    { site: SITE, startNumber: 10, currentNumber: 10, prefix: 'PO' },
    { site: OTHER_SITE, currentNumber: 99 },
  ]);
  expect(collections.importbatches).toContainEqual({ site: SITE, kind: 'ACCOUNT' });
  expect(result).toEqual(expect.objectContaining({ site: SITE, accountsReset: 2, numberFormatsReset: 1 }));
  expect(result.deletedCounts.notifications).toBe(2);
  expect(TransactionResetLog.create).toHaveBeenCalledWith([expect.objectContaining({ accountsReset: 2 })], { session });
  expect(logger.warn).toHaveBeenCalledTimes(1);
  expect(session.endSession).toHaveBeenCalledTimes(1);
});

test.each(['role', 'token', 'site', 'confirmation'])(
  'rejects invalid %s before starting any database work',
  async (invalid) => {
    const user = { ...actor };
    let confirmation = 'RESET TRANSACTIONS';
    if (invalid === 'role') user.role = 'admin';
    if (invalid === 'token') user.isApiToken = true;
    if (invalid === 'site') user.site = undefined;
    if (invalid === 'confirmation') confirmation = 'reset';
    await expect(resetTransactions(user, confirmation)).rejects.toThrow();
    expect(mongoose.startSession).not.toHaveBeenCalled();
    expect(mongoose.connection.db.collection).not.toHaveBeenCalled();
  }
);

test('aborts without deleting anything when the authenticated site no longer exists', async () => {
  collections.sites = [];
  await expect(resetTransactions(actor, 'RESET TRANSACTIONS')).rejects.toMatchObject({ statusCode: 404 });
  expect(aborted).toBe(true);
  expect(collections.sales).toHaveLength(3);
  expect(TransactionResetLog.create).not.toHaveBeenCalled();
  expect(session.endSession).toHaveBeenCalled();
});

test.each(['write', 'audit'])('rolls back every collection and balance when %s fails', async (failure) => {
  const before = JSON.parse(JSON.stringify(collections));
  if (failure === 'write') failAt = 'assets';
  else failAudit = true;
  await expect(resetTransactions(actor, 'RESET TRANSACTIONS')).rejects.toThrow('failed');
  expect(committed).toBe(false);
  expect(aborted).toBe(true);
  expect(collections).toEqual(before);
  expect(logger.warn).not.toHaveBeenCalled();
  expect(session.endSession).toHaveBeenCalled();
});

test('repeating reset succeeds with zero deleted documents', async () => {
  await resetTransactions(actor, 'RESET TRANSACTIONS');
  const result = await resetTransactions(actor, 'RESET TRANSACTIONS');
  expect(Object.values(result.deletedCounts).every((count) => count === 0)).toBe(true);
});
