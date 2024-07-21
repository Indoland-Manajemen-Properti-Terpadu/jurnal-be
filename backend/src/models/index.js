/* eslint-disable no-console */
const { Token } = require('./token.model');
const { User } = require('./user.model');
const { Site } = require('./site.model');
const { Account } = require('./account.model');
const { Product } = require('./product.model');
const { Transaction } = require('./transaction.model');
const { ReconciliationDetail } = require('./reconciliationDetail.model');
const { Tenant } = require('./tenant.model');
const { Unit } = require('./unit.model');
const { AccessRole, Menu, MenuAccessRolePermission, UserAccessRole } = require('./roleMenus');
const { AppRoute } = require('./appRoutes.model');
const { b64e } = require('../utils/b64');
const { idMap } = require('../utils/arrayMap');

module.exports = {
  Token,
  User,
  Site,
  AccessRole,
  Menu,
  Account,
  Transaction,
  ReconciliationDetail,
  Product,
  MenuAccessRolePermission,
  UserAccessRole,
  Unit,
  AppRoute,
};

/**
 * Init DB Dummy Data Globaly
 */
(async () => {
  /**
   * add dummy: {@link Site} `Park Royale`
   */
  let siteId;
  const siteAccessKey = b64e('testKey'); // DONOTEDIT
  const site = { name: 'Park Royale', accessKey: siteAccessKey };
  const siteF = await Site.findOne({ accessKey: site.accessKey });
  if (!siteF) {
    const newSite = await Site.create(site);
    siteId = newSite.id;
    console.log(`Creating Data \`Site\` => \`${siteId}\``);
  } else {
    const siteFU = await Site.findByIdAndUpdate(siteF.id, site);
    siteId = siteFU.id;
    console.log(`Editing Data \`Site\` => \`${siteId}\``);
  }
  /**
   * add dummy: {@link Menu}
   */
  let menuIds;
  const menus = [
    { menuId: 'JP-JOURNAL', name: 'Jurnale' },
    { menuId: 'JP-ACCOUNT', name: 'Akun' },
    { menuId: 'JP-ROLE', name: 'Role' },
    { menuId: 'JP-USER', name: 'Role' },
  ];
  await Menu.deleteMany({});
  const newMenus = await Menu.create(menus);
  menuIds = newMenus.map(idMap);
  console.log(`Creating Data \`Menu\` => \`${menuIds}\``);
  /**
   * add dummy: {@link MenuAccessRolePermission} for `Utimate`, `Basic`, `Viewer` {@link AccessRole}
   */
  let mARPIds;
  const dullPermission = {
    create: false,
    read: false,
    update: false,
    delete: false,
  };
  const viewerPermission = {
    ...dullPermission,
    read: true,
  };
  const basicPermission = {
    ...viewerPermission,
    create: true,
    update: true,
  };
  const ultimatePermission = {
    ...basicPermission,
    delete: true,
  };
  const menuAccessRolePermissionsUltimate = menuIds.map((id) => ({
    menu: id,
    ...ultimatePermission,
  }));
  const menuAccessRolePermissionsBasic = menuIds.map((id) => ({
    menu: id,
    ...basicPermission,
  }));
  const menuAccessRolePermissionsViewer = menuIds.map((id) => ({
    menu: id,
    ...viewerPermission,
  }));
  const menuAccessRolePermissionsDull = menuIds.map((id) => ({
    menu: id,
    ...dullPermission,
  }));
  await MenuAccessRolePermission.deleteMany({});
  const newMARP = await MenuAccessRolePermission.create([
    ...menuAccessRolePermissionsUltimate,
    ...menuAccessRolePermissionsBasic,
    ...menuAccessRolePermissionsViewer,
    ...menuAccessRolePermissionsDull,
  ]);
  mARPIds = newMARP.map(idMap);
  console.log(`Creating Data \`MenuAccessRolePermission\` => \`${mARPIds}\``);
  /**
   * add dummy: {@link AccessRole} `Ultimate`
   */
  let aRIds;
  const accessRoleName = ['Ultimate', `Basic`, `Viewer`, `Dull`]; // DONOTEDIT
  const accessRoleUltimate = {
    name: accessRoleName[0],
    menuAccessRolePermission: (await MenuAccessRolePermission.find(ultimatePermission)).map(idMap),
    isDefault: true,
  };
  const accessRoleBasic = {
    name: accessRoleName[1],
    menuAccessRolePermission: (await MenuAccessRolePermission.find(basicPermission)).map(idMap),
    isDefault: true,
  };
  const accessRoleViewer = {
    name: accessRoleName[2],
    menuAccessRolePermission: (await MenuAccessRolePermission.find(viewerPermission)).map(idMap),
    isDefault: true,
  };
  const accessRoleDull = {
    name: accessRoleName[3],
    menuAccessRolePermission: (await MenuAccessRolePermission.find(dullPermission)).map(idMap),
    isDefault: true,
  };
  await AccessRole.deleteMany({});
  const newAR = await AccessRole.create([accessRoleUltimate, accessRoleBasic, accessRoleViewer, accessRoleDull]);
  aRIds = newAR.map(idMap);
  console.log(`Creating Data \`AccessRole\` => \`${aRIds}\``);
  /**
   * add dummy: {@link User} `superadmin` and `admin`
   */
  let userIds;
  const userDefaultParams = {
    password: 'password123',
    site: siteId,
    isEmailVerified: true,
  };
  const userSuperadmin = {
    email: 'test.superadmin@mail.com',
    role: 'superadmin',
    name: 'Superadmin',
    ...userDefaultParams,
  };
  const userAdminUltimate = {
    email: 'test.admin.ultimate@mail.com',
    role: 'admin',
    name: 'Admin',
    ...userDefaultParams,
    accessRole: [(await AccessRole.findOne({ name: accessRoleName[0] })).id],
  };
  const userAdminBasic = {
    email: 'test.admin.basic@mail.com',
    role: 'admin',
    name: 'Admin',
    ...userDefaultParams,
    accessRole: [
      (await AccessRole.findOne({ name: accessRoleName[1] })).id,
      (await AccessRole.findOne({ name: accessRoleName[2] })).id,
    ],
  };
  const userAdminViewer = {
    email: 'test.admin.viewer@mail.com',
    role: 'admin',
    name: 'Admin',
    ...userDefaultParams,
    accessRole: [(await AccessRole.findOne({ name: accessRoleName[2] })).id],
  };
  const userAdminDull = {
    email: 'test.admin.dull@mail.com',
    role: 'admin',
    name: 'Admin',
    ...userDefaultParams,
    accessRole: [(await AccessRole.findOne({ name: accessRoleName[3] })).id],
  };
  await User.deleteMany({});
  const newUser = await User.create([userSuperadmin, userAdminUltimate, userAdminBasic, userAdminViewer, userAdminDull]);
  userIds = newUser.map(idMap);
  console.log(`Creating Data \`User\` => \`${userIds}\``);
})();
