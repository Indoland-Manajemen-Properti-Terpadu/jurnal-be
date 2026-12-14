const { syncResetPermissions } = require('../../../scripts/lib/syncResetPermissions');
const resetMenus = require('../../../src/modules/transactionReset/transactionReset.menu');

const matches = (row, filter) =>
  Object.entries(filter).every(([key, value]) => (value && value.$in ? value.$in.includes(row[key]) : row[key] === value));
let rows;
let writes;
let db;
let seq;
const session = { transaction: true };

beforeEach(() => {
  seq = 0;
  writes = [];
  rows = {
    menus: [{ _id: 'other-menu', menuId: 'KEEP', name: 'Keep' }],
    accessroles: [
      { _id: 'default', name: 'Super Admin', isDefault: true, menuAccessRolePermission: ['keep'] },
      { _id: 'custom', name: 'Super Admin', isDefault: false, menuAccessRolePermission: ['keep'] },
      { _id: 'admin', name: 'Admin', isDefault: true, menuAccessRolePermission: ['keep'] },
    ],
    menuaccessrolepermissions: [{ _id: 'keep', menu: 'other-menu', create: true, delete: false }],
    users: [{ role: 'user', accessRole: ['default'] }],
  };
  db = {
    collection: (name) => ({
      find: (filter) => ({ toArray: async () => rows[name].filter((row) => matches(row, filter)) }),
      findOne: async (filter) => rows[name].find((row) => matches(row, filter)),
      insertOne: async (document, options) => {
        expect(options.session).toBe(session);
        const insertedId = `new-${++seq}`;
        rows[name].push({ ...document, _id: insertedId });
        writes.push(name);
        return { insertedId };
      },
      updateOne: async (filter, update, options) => {
        expect(options.session).toBe(session);
        Object.assign(
          rows[name].find((row) => matches(row, filter)),
          update.$set
        );
        writes.push(name);
        return { matchedCount: 1 };
      },
    }),
  };
});

test('dry-run reports missing menus/rights without any write', async () => {
  const before = JSON.stringify(rows);
  const report = await syncResetPermissions(db, null);
  expect(report).toMatchObject({ apply: false, roleUpdated: true });
  expect(report.menus).toHaveLength(2);
  expect(report.menus.every((item) => item.createMenu && item.grantDelete)).toBe(true);
  expect(JSON.stringify(rows)).toBe(before);
  expect(writes).toEqual([]);
});

test('adds only reset delete rights to default Super Admin and is idempotent', async () => {
  const unrelated = JSON.parse(
    JSON.stringify({
      users: rows.users,
      roles: rows.accessroles.slice(1),
      menu: rows.menus[0],
      permission: rows.menuaccessrolepermissions[0],
    })
  );
  await syncResetPermissions(db, session, { apply: true });
  expect(rows.menus).toHaveLength(3);
  expect(rows.menuaccessrolepermissions).toHaveLength(3);
  const resetRights = rows.menuaccessrolepermissions.slice(1);
  expect(resetRights.every((item) => !item.create && !item.read && !item.update && item.delete)).toBe(true);
  expect(rows.accessroles[0].menuAccessRolePermission).toEqual(['keep', ...resetRights.map((item) => item._id)]);
  expect({
    users: rows.users,
    roles: rows.accessroles.slice(1),
    menu: rows.menus[0],
    permission: rows.menuaccessrolepermissions[0],
  }).toEqual(unrelated);
  writes = [];
  expect((await syncResetPermissions(db, session, { apply: true })).roleUpdated).toBe(false);
  expect(writes).toEqual([]);
});

test('repairs a shared denied permission with a dedicated record without granting other roles', async () => {
  rows.menus.push({ ...resetMenus[0], _id: 'reset-menu' });
  const shared = { _id: 'shared', menu: 'reset-menu', create: false, read: false, update: false, delete: false };
  rows.menuaccessrolepermissions.push(shared);
  rows.accessroles[0].menuAccessRolePermission.push('shared');
  rows.accessroles[1].menuAccessRolePermission.push('shared');
  const customBefore = JSON.stringify(rows.accessroles[1]);
  await syncResetPermissions(db, session, { apply: true });
  expect(JSON.stringify(rows.accessroles[1])).toBe(customBefore);
  expect(shared.delete).toBe(false);
  expect(rows.accessroles[0].menuAccessRolePermission).not.toContain('shared');
  expect(rows.menuaccessrolepermissions).toContain(shared);
});

test.each([0, 2])('fails closed when there are %s default Super Admin roles', async (count) => {
  rows.accessroles = count ? [rows.accessroles[0], { ...rows.accessroles[0], _id: 'duplicate' }] : rows.accessroles.slice(1);
  await expect(syncResetPermissions(db, session, { apply: true })).rejects.toThrow('exactly one');
  expect(writes).toEqual([]);
});

test('refuses apply without a transaction', async () => {
  await expect(syncResetPermissions(db, null, { apply: true })).rejects.toThrow('requires a transaction');
  expect(writes).toEqual([]);
});
