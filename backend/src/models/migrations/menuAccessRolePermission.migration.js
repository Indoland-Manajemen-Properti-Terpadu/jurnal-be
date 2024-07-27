/* eslint-disable import/no-extraneous-dependencies */
/* eslint-disable no-await-in-loop */
const _ = require('lodash');
const { MenuAccessRolePermission, AccessRole, Menu } = require('../index');
const menuMigration = require('./menu.migration');
const { idMap, fieldMap } = require('../../utils/arrayMap');
const { ACCESS_METHOD } = require('../../constant/roles');

const _t = true;

const allTrue = {
  create: _t,
  read: _t,
  update: _t,
  delete: _t,
};

const dataAccessRole = [
  { name: 'Super Admin', isDefault: true },
  { name: 'Admin', isDefault: true },
  { name: 'Accountant', isDefault: true },
  { name: 'Report Viewer', isDefault: true },
  { name: 'Banker', isDefault: true },
  { name: 'Receivable Clerk', isDefault: true },
  { name: 'Payable Clerk', isDefault: true },
  { name: 'Expenditure Clerk', isDefault: true },
  { name: 'Warehousing', isDefault: true },
  { name: 'Production', isDefault: true },
];

const dataPermission = [
  // 0 - Super Admin
  menuMigration.data.map(({ menuId }) => ({ menuId, ...allTrue })),
  // 1 - Admin
  [{ menuId: 'JP-SETTING', ...allTrue }],
  // 2 - Accountant
  menuMigration.data
    .filter(({ menuId }) => !['JP-PRODUCT', 'JP-ASSET'].map((e) => menuId.includes(e)).some((e) => e))
    .map(({ menuId }) => {
      const cud = [
        'JP-BNC',
        'JP-BUDGET',
        'JP-PURCHASE',
        'JP-PURCHASE-SALE',
        'JP-PURCHASE-PURCHASE',
        'JP-GENLEDGER',
      ].includes(menuId);
      return { menuId, read: _t, create: cud, update: cud, delete: cud };
    }),
  // 3 - Report Viewer
  menuMigration.data
    .filter(({ menuId }) => ['JP-REPORT'].map((e) => menuId.includes(e)).some((e) => e))
    .map(({ menuId }) => ({ menuId, read: _t })),
  // 4 - Banker
  [
    { menuId: 'JP-REPORT-BANK', read: _t },
    { menuId: 'JP-BNC', ...allTrue },
  ],
  // 5 - Receivable Clerk
  [
    { menuId: 'JP-REPORT-SALES', read: _t },
    ...menuMigration.data
      .filter(({ menuId }) => ['JP-PURCHASE-SALE', 'JP-CONTACT', 'JP-STOCK'].map((e) => menuId.includes(e)).some((e) => e))
      .map(({ menuId }) => ({ menuId, ...allTrue })),
  ],
  // 6 - Payable Clerk
  [
    { menuId: 'JP-REPORT-PURCHASE', read: _t },
    ...menuMigration.data
      .filter(({ menuId }) =>
        ['JP-PURCHASE-PURCHASE', 'JP-CONTACT', 'JP-STOCK'].map((e) => menuId.includes(e)).some((e) => e)
      )
      .map(({ menuId }) => ({ menuId, ...allTrue })),
  ],
  // 7 - Expenditure Clerk
  [
    ...menuMigration.data
      .filter(({ menuId }) =>
        [
          'JP-REPORT-BGR',
          'JP-REPORT-SALES',
          'JP-REPORT-PURCHASE',
          'JP-REPORT-EXCHANGE',
          'JP-REPORT-BANK',
          'JP-BUDGET',
          'JP-COST',
          'JP-CONTACT',
        ]
          .map((e) => menuId.includes(e))
          .some((e) => e)
      )
      .map(({ menuId }) => {
        const cud = ['JP-BUDGET', 'JP-COST', 'JP-CONTACT'].includes(menuId);
        return { menuId, read: _t, create: cud, update: cud, delete: cud };
      }),
  ],
  // 8 - Warehousing
  [
    { menuId: 'JP-REPORT-PRODUCT', read: _t },
    ...menuMigration.data
      .filter(({ menuId }) => ['JP-STOCK'].map((e) => menuId.includes(e)).some((e) => e))
      .map(({ menuId }) => ({ menuId, ...allTrue })),
  ],
  // 9 - Production
  [
    ...menuMigration.data
      .filter(({ menuId }) => ['JP-PRODUCT'].map((e) => menuId.includes(e)).some((e) => e))
      .map(({ menuId }) => ({ menuId, ...allTrue })),
  ],
];

const migrate = async () => {
  await MenuAccessRolePermission.deleteMany({});
  await AccessRole.deleteMany({});
  let i = 0;
  // eslint-disable-next-line no-restricted-syntax
  for (const accessRole of dataAccessRole) {
    const menus = await Menu.find({
      menuId: {
        $in: dataPermission[i].map(fieldMap('menuId')),
      },
    });
    const menuIds = menus.map(fieldMap('id', 'menuId'));

    // Create objects keyed by menuId
    const keyedMenuIds = _.keyBy(menuIds, 'menuId');
    const keyedPermissions = _.keyBy(dataPermission[i], 'menuId');

    // Merge the keyed objects
    const merged = _.merge(keyedMenuIds, keyedPermissions);
    // Convert the merged object back to an array
    const newMenuRolePermission = _.map(_.values(merged), (e) => ({
      ..._.pick(e, Object.values(ACCESS_METHOD)),
      menu: e.id,
    }));

    // create menu permission
    const menuPermissions = await MenuAccessRolePermission.create(newMenuRolePermission);
    // create access role
    await AccessRole.create({ ...accessRole, menuAccessRolePermission: menuPermissions.map(idMap) });
    i += 1;
  }
};

module.exports = { migrate, dataAccessRole, dataPermission };
