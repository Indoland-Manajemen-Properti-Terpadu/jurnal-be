/* eslint-disable no-lonely-if */
/* eslint-disable no-unused-vars */
/* eslint-disable no-restricted-syntax */
/* eslint-disable no-empty */
/* eslint-disable no-console */
/* eslint-disable import/no-extraneous-dependencies */
/* eslint-disable no-await-in-loop */
const _ = require('lodash');
const { MenuAccessRolePermission, AccessRole, Menu } = require('../index');
const menuMigration = require('./menu.migration');
const { idMap, fieldMap, everyIsTrue } = require('../../utils/arrayMap');
const { ACCESS_METHOD, ACCESS_ROLE_DEFAULT, MENU } = require('../../constant/roles');
const { mergeKeyObject } = require('../../utils/objectUtils');
const config = require('../../config/config');

const tr = true;

const allTrue = {
  create: tr,
  read: tr,
  update: tr,
  delete: tr,
};

const dataAccessRole = [
  {
    // name: 'Super Admin',
    name: ACCESS_ROLE_DEFAULT.SUPERADMIN,
    isDefault: true,
    description: `• Invite new users.
• View and add all transaction data.
• View all pages in the Journal
• Change and delete data`,
  },
  {
    // name: 'Admin',
    name: ACCESS_ROLE_DEFAULT.ADMIN,
    isDefault: true,
  },
  {
    // name: 'Accountant',
    name: ACCESS_ROLE_DEFAULT.ACCOUNTANT,
    isDefault: true,
  },
  {
    // name: 'Report Viewer',
    name: ACCESS_ROLE_DEFAULT.REPORT_VIEWER,
    isDefault: true,
  },
  {
    // name: 'Banker',
    name: ACCESS_ROLE_DEFAULT.BANKER,
    isDefault: true,
  },
  {
    // name: 'Receivable Clerk',
    name: ACCESS_ROLE_DEFAULT.REC_CLERK,
    isDefault: true,
  },
  {
    // name: 'Payable Clerk',
    name: ACCESS_ROLE_DEFAULT.PAY_CLERK,
    isDefault: true,
  },
  {
    // name: 'Expenditure Clerk',
    name: ACCESS_ROLE_DEFAULT.EXP_CLERK,
    isDefault: true,
  },
  {
    // name: 'Warehousing',
    name: ACCESS_ROLE_DEFAULT.WAREHOUSING,
    isDefault: true,
  },
  {
    // name: 'Production',
    name: ACCESS_ROLE_DEFAULT.PRODUCTION,
    isDefault: true,
  },
];
//

const setCRUD =
  (array) =>
  ({ menuId, parentMenuId }) => {
    const found = array.findLast(
      ({ menuId: _m, parentMenuId: _p }) => (!!_m && _m === menuId) || (!!_p && _p === parentMenuId)
    );
    if (found) {
      const { menuId: _m, parentMenuId: _p, ...rest } = found;
      return {
        menuId,
        ...rest,
      };
    }
    return {
      menuId,
    };
  };

const dataPermission = [
  // 0 - Super Admin
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.REPORT, parentMenuId: MENU.REPORT, read: tr },
      { menuId: MENU.BNC, parentMenuId: MENU.BNC, ...allTrue },
      { menuId: MENU.BUDGET, parentMenuId: MENU.BUDGET, create: tr, read: tr },
      { menuId: MENU.PURCHASE, parentMenuId: MENU.PURCHASE, ...allTrue },
      { menuId: MENU.PURCHASE_IF, create: tr },
      { menuId: MENU.SALES, parentMenuId: MENU.SALES, ...allTrue },
      { menuId: MENU.SALES_IF, create: tr },
      { menuId: MENU.COST, parentMenuId: MENU.COST, ...allTrue },
      { menuId: MENU.COST_PB, create: tr, read: tr },
      { menuId: MENU.CONTACT, parentMenuId: MENU.CONTACT, ...allTrue },
      { menuId: MENU.PRODUCT, parentMenuId: MENU.PRODUCT, ...allTrue },
      { menuId: MENU.PRDCTN, parentMenuId: MENU.PRDCTN, ...allTrue },
      { menuId: MENU.ASSET_MGMT, parentMenuId: MENU.ASSET_MGMT, ...allTrue },
      { menuId: MENU.GENLEDGER, parentMenuId: MENU.GENLEDGER, ...allTrue },
      { menuId: MENU.SETTING, parentMenuId: MENU.SETTING, ...allTrue },
    ])
  ),
  // 1 - Admin
  menuMigration.data.map(setCRUD([{ menuId: MENU.SETTING, parentMenuId: MENU.SETTING, ...allTrue }])),
  // 2 - Accountant
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.REPORT, parentMenuId: MENU.REPORT, read: tr },
      { menuId: MENU.BNC, parentMenuId: MENU.BNC, ...allTrue },
      { menuId: MENU.BUDGET, parentMenuId: MENU.BUDGET, create: tr, read: tr },
      { menuId: MENU.PURCHASE, parentMenuId: MENU.PURCHASE, ...allTrue },
      { menuId: MENU.PURCHASE_IF, create: tr },
      { menuId: MENU.SALES, parentMenuId: MENU.SALES, ...allTrue },
      { menuId: MENU.SALES_IF, create: tr },
      { menuId: MENU.GENLEDGER, parentMenuId: MENU.GENLEDGER, ...allTrue },
    ])
  ),
  // 3 - Report Viewer
  menuMigration.data.map(setCRUD([{ menuId: MENU.REPORT, parentMenuId: MENU.REPORT, read: tr }])),
  // 4 - Banker
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.REPORT_BANK, read: tr },
      { menuId: MENU.BNC, parentMenuId: MENU.BNC, ...allTrue },
    ])
  ),
  // 5 - Receivable Clerk
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.REPORT_SALES, read: tr },
      { menuId: MENU.SALES, parentMenuId: MENU.SALES, ...allTrue },
      { menuId: MENU.SALES_IF, create: tr },
      { menuId: MENU.CONTACT, parentMenuId: MENU.CONTACT, ...allTrue },
      { menuId: MENU.PRODUCT, parentMenuId: MENU.PRODUCT, ...allTrue },
    ])
  ),
  // 6 - Payable Clerk
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.REPORT_PURCHASE, read: tr },
      { menuId: MENU.PURCHASE, parentMenuId: MENU.PURCHASE, ...allTrue },
      { menuId: MENU.PURCHASE_IF, create: tr },
      { menuId: MENU.CONTACT, parentMenuId: MENU.CONTACT, ...allTrue },
      { menuId: MENU.PRODUCT, parentMenuId: MENU.PRODUCT, ...allTrue },
    ])
  ),
  // 7 - Expenditure Clerk
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.REPORT_BGR, read: tr },
      { menuId: MENU.REPORT_SALES, read: tr },
      { menuId: MENU.REPORT_PURCHASE, read: tr },
      { menuId: MENU.REPORT_EXCHANGE, read: tr },
      { menuId: MENU.REPORT_BANK, read: tr },
      { menuId: MENU.COST, parentMenuId: MENU.COST, ...allTrue },
      { menuId: MENU.COST_PB, create: tr, read: tr },
      { menuId: MENU.CONTACT, parentMenuId: MENU.CONTACT, ...allTrue },
    ])
  ),
  // 8 - Warehousing
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.REPORT_PRODUCT, read: tr },
      { menuId: MENU.PRODUCT, parentMenuId: MENU.PRODUCT, ...allTrue },
    ])
  ),
  // 9 - Production
  menuMigration.data.map(
    setCRUD([
      { menuId: MENU.REPORT_PRODUCT, read: tr },
      { menuId: MENU.PRDCTN, parentMenuId: MENU.PRDCTN, ...allTrue },
    ])
  ),
];

const migrate = async () => {
  console.log('Start migration `accessRole` and `menuAccessRolePermission`');
  try {
    // ------------------------------------------------------------------
    if (dataAccessRole.length !== dataPermission.length) {
      throw new Error('`dataAccessRole` and `dataPermission` not synced');
    }
    // ------------------------------------------------------------------
    // Collect all accessRole name from the data array
    // ------------------------------------------------------------------
    const accessRoleNamesInData = dataAccessRole.map(fieldMap('name'));
    // ------------------------------------------------------------------
    let i = 0;
    // ------------------------------------------------------------------
    // Update or insert documents based on the provided data
    // ------------------------------------------------------------------
    for (const dtAccessRole of dataAccessRole) {
      const f = { name: dtAccessRole.name, isDefault: true };
      const eAccessRole = await AccessRole.findOne(f);

      // ------------------------------------------------------------------
      const menuIds = (
        await Menu.find({
          menuId: {
            $in: dataPermission[i].map(fieldMap('menuId')),
          },
        })
      ).map(fieldMap('id', 'menuId'));
      // ------------------------------------------------------------------
      if (eAccessRole) {
        // ------------------------------------------------------------------
        const checkUpdate = [
          eAccessRole.menuAccessRolePermission.length === dataPermission[i].length,
          eAccessRole.menuAccessRolePermission.length === menuIds.length,
          _.isEqual(_.pick(eAccessRole, ['name', 'description', 'isDefault']), {
            description: undefined,
            ..._.pick(dtAccessRole, ['name', 'description', 'isDefault']),
          }),
        ].every(everyIsTrue);
        // ------------------------------------------------------------------
        if (!checkUpdate) {
          const nMenuAccessRolePermission = _.map(
            mergeKeyObject('menuId', menuIds, dataPermission[i]),
            (e) =>
              new MenuAccessRolePermission({
                ..._.pick(e, Object.values(ACCESS_METHOD)),
                menu: e.id,
              })
          );
          // ------------------------------------------------------------------
          const createMenuAccessRolePermission =
            eAccessRole.menuAccessRolePermission.length !== nMenuAccessRolePermission.length;
          if (createMenuAccessRolePermission) {
            await MenuAccessRolePermission.deleteMany({ _id: { $in: eAccessRole.menuAccessRolePermission } });
            const menuAccessRolePermission = _.map(nMenuAccessRolePermission, fieldMap('_id'));
            dtAccessRole.menuAccessRolePermission = menuAccessRolePermission;
            nMenuAccessRolePermission.forEach(async (dt) => {
              await dt.save();
            });
          }
          // ------------------------------------------------------------------
          await AccessRole.updateOne(f, dtAccessRole);
          if (config.migration.log) console.log('Update access role:', eAccessRole.name);
        } else {
          if (config.migration.log) console.log('No update access role:', eAccessRole.name);
        }
      } else {
        const nAccessRole = new AccessRole(dtAccessRole);
        const nMenuAccessRolePermission = _.map(
          mergeKeyObject('menuId', menuIds, dataPermission[i]),
          (e) =>
            new MenuAccessRolePermission({
              ..._.pick(e, Object.values(ACCESS_METHOD)),
              menu: e.id,
            })
        );
        nAccessRole.menuAccessRolePermission = _.map(nMenuAccessRolePermission, fieldMap('_id'));
        nMenuAccessRolePermission.forEach(async (dt) => {
          await dt.save();
        });
        await nAccessRole.save();
        if (config.migration.log) console.log('New access role:', nAccessRole.name);
      }
      // console.log(eAccessRole);
      i += 1;
    }
    // ------------------------------------------------------------------
    // ------------------------------------------------------------------
    // Find and remove documents that are not in the provided data
    // ------------------------------------------------------------------
    const fd = { name: { $nin: accessRoleNamesInData }, isDefault: true };
    const findToDelete = await AccessRole.find(fd);
    for (const dt of findToDelete) {
      for (const dtPerm of dt.menuAccessRolePermission) {
        const hasSameRoles = await AccessRole.find({ menuAccessRolePermission: dtPerm });
        if (hasSameRoles.length === 1) {
          await MenuAccessRolePermission.findByIdAndDelete(dtPerm._id);
        }
      }
    }
    const deleteResult = await AccessRole.deleteMany(fd);
    // ------------------------------------------------------------------
    if (deleteResult.deletedCount > 0) {
      if (config.migration.log) console.log('Removed access role not in data:', deleteResult.deletedCount);
    } else {
      if (config.migration.log)
        console.log('No access roles to remove; all access roles are up-to-date with the provided data.');
    }
    // ------------------------------------------------------------------
  } catch (e) {
    if (config.migration.log) console.error('Error migrating `accessRole` and `menuAccessRolePermission`:', e);
  }
  // ------------------------------------------------------------------
  console.log('End migration `accessRole` and `menuAccessRolePermission`');
};

module.exports = { migrate, dataAccessRole, dataPermission };
