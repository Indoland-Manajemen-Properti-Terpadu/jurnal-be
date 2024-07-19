/* eslint-disable no-console */
const { Token } = require('./token.model');
const { User } = require('./user.model');
const { Site } = require('./site.model');
const { AccessRole } = require('./accessRole.model');
const { Menu } = require('./menu.model');
const { Account } = require('./account.model');
const { Product } = require('./product.model');
const { Transaction } = require('./transaction.model');
const { ReconciliationDetail } = require('./reconciliationDetail.model');

module.exports = {
  Token,
  User,
  Site,
  AccessRole,
  Menu,
  Account,
  Transaction,
  ReconciliationDetail,
};

/**
 * Init DB Dummy Data
 */
(async () => {
  let siteId;
  // add Site `Park Royale`
  const site = { name: 'Park Royale', accessKey: 'test_key' };
  const siteF = await Site.findOne({ accessKey: 'test_key' });
  if (!siteF) {
    const newSite = await Site.create(site);
    siteId = newSite.id;
    console.log(`Creating Data \`Site\` => \`${newSite.id}\``);
  } else {
    const siteFU = await Site.updateOne({ id: siteF.id }, site);
    siteId = siteFU.id;
  }

  // add Menu
  let menuIds;
  const menus = [
    { route: '/user', method: 'POST', name: 'Create User' },
    { route: '/user', method: 'GET', name: 'Get User' },
  ];
  const menuNames = menus.map((m) => m.name);
  const menusF = await Menu.find({ name: { $in: menuNames } });
  if (menusF.length !== menus.length) {
    await Menu.remove({});
    const newMenus = await Menu.create(menus);
    menuIds = newMenus.map((nm) => nm.id);
    console.log(`Creating Data \`Menu\` => ${menuIds}`);
  } else {
    menuIds = menusF.map((nm) => nm.id);
  }

  // add AccessRole `Default`
  let accessRoleId;
  const accessRole = { name: 'Default', menu: menuIds };
  const accessRoleF = await AccessRole.findOne({ name: accessRole.name });
  if (!accessRoleF) {
    await AccessRole.remove({});
    const newAccessRole = await AccessRole.create(accessRole);
    accessRoleId = newAccessRole.id;
    console.log(`Creating Data \`AccessRole\` => \`${newAccessRole.id}\``);
  } else {
    accessRoleId = accessRoleF.id;
  }

  // add User `Superadmin` `test@mail.com` `password123`
  let userId;
  const user = {
    email: 'test@mail.com',
    password: 'password123',
    role: 'superadmin',
    name: 'Superadmin',
    site: siteId,
    accessRole: accessRoleId,
  };
  const userF = await User.findOne({ email: user.email });
  if (!userF && siteId) {
    const newUser = await User.create(user);
    console.log(`Creating Data \`User\` => \`${newUser.id}\``);
    userId = newUser.id;
  } else {
    const userFU = await User.updateOne({ id: userF.id }, user);
    // eslint-disable-next-line no-unused-vars
    userId = userFU.id;
  }
})();
