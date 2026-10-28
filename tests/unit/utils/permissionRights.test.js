const { isUnrestricted, findExceedingRights } = require('../../../src/utils/permissionRights');

const perm = (menuId, flags) => ({ menu: { menuId }, create: false, read: false, update: false, delete: false, ...flags });
const accountant = { role: 'user', accessRole: [], mergedPermissions: [perm('JP-SALES', { create: true, read: true })] };

describe('permissionRights', () => {
  test('isUnrestricted is true for superadmin, the API token and the default Super Admin role only', () => {
    expect(isUnrestricted({ role: 'superadmin' })).toBe(true);
    expect(isUnrestricted({ isApiToken: true })).toBe(true);
    expect(isUnrestricted({ role: 'user', accessRole: [{ isDefault: true, name: 'Super Admin' }] })).toBe(true);
    expect(isUnrestricted({ role: 'user', accessRole: [{ isDefault: true, name: 'Admin' }] })).toBe(false);
    expect(isUnrestricted({ role: 'user', accessRole: [{ isDefault: false, name: 'Super Admin' }] })).toBe(false);
  });

  test('allows rights the actor holds, as request input or populated permissions', () => {
    expect(findExceedingRights([{ menuId: 'JP-SALES', read: true }], accountant)).toEqual([]);
    expect(findExceedingRights([perm('JP-SALES', { create: true })], accountant)).toEqual([]);
  });

  test('reports rights the actor does not hold', () => {
    expect(findExceedingRights([{ menuId: 'JP-SALES', read: true, delete: true }], accountant)).toEqual(['JP-SALES:delete']);
    expect(findExceedingRights([{ menuId: 'JP-GL', read: true }], accountant)).toEqual(['JP-GL:read']);
  });

  test('ignores false flags and rights the role already had', () => {
    expect(findExceedingRights([{ menuId: 'JP-GL', read: false }], accountant)).toEqual([]);
    expect(findExceedingRights([{ menuId: 'JP-GL', read: true }], accountant, [perm('JP-GL', { read: true })])).toEqual([]);
  });

  test('unrestricted actors can grant anything', () => {
    expect(findExceedingRights([{ menuId: 'JP-GL', delete: true }], { role: 'superadmin' })).toEqual([]);
  });

  test('an actor without roles can grant nothing', () => {
    expect(findExceedingRights([{ menuId: 'JP-SALES', read: true }], { role: 'user' })).toEqual(['JP-SALES:read']);
  });
});
