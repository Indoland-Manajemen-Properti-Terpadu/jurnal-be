jest.mock('../../../src/models', () => ({
  MenuAccessRolePermission: {},
  AccessRole: {},
  Menu: {},
}));
jest.mock('../../../src/config/config', () => ({ migration: { log: false } }));
const { dataAccessRole, dataPermission } = require('../../../src/models/migrations/menuAccessRolePermission.migration');
const { data: menus } = require('../../../src/models/migrations/menu.migration');
const { MENU, ACCESS_ROLE_DEFAULT } = require('../../../src/constant/roles');

test.each([MENU.SETTING_TRANSACTION_RESET, MENU.SETTING_SITE_RESET])(
  'reset menu %s enables only delete and gives rights only to Super Admin',
  (menuId) => {
    expect(menus.find((menu) => menu.menuId === menuId)).toMatchObject({
      parentMenuId: MENU.SETTING,
      enabled: ['d'],
      actions: { delete: expect.stringContaining('Tidak dapat dibatalkan') },
    });
    dataAccessRole.forEach((role, index) => {
      const permission = dataPermission[index].find((item) => item.menuId === menuId);
      expect(permission).toBeDefined();
      expect(!!permission.delete).toBe(role.name === ACCESS_ROLE_DEFAULT.SUPERADMIN);
      expect(!!permission.create || !!permission.read || !!permission.update).toBe(false);
    });
  }
);
