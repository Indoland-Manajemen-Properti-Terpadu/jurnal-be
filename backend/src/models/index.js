/* eslint-disable no-console */
const { Token } = require('./token.model');
const { User } = require('./user.model');
const { Site } = require('./site.model');
const { AccessRole } = require('./accessRole.model');
const { Menu } = require('./menu.model');
const { AccessRoleMenu } = require('./accessRoleMenu.model');
const { Account } = require('./account.model');

module.exports = {
  Token,
  User,
  Site,
  AccessRole,
  Menu,
  AccessRoleMenu,
  Account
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

  // add AccessRole `Default`
  let accessRoleId;
  const accessRole = { name: 'Default' };
  const accessRoleF = await AccessRole.findOne(accessRole);
  if (!accessRoleF) {
    const newAccessRole = await AccessRole.create(accessRole);
    accessRoleId = newAccessRole.id;
    console.log(`Creating Data \`AccessRole\` => \`${newAccessRole.id}\``);
  } else {
    accessRoleId = accessRoleF.id;
  }

  // add Menu
  let menuIds;
  const menus = [
    { route: '/user', method: 'POST', name: 'Create User' },
    { route: '/user', method: 'GET', name: 'Get User' },
  ];
  const menuNames = menus.map((m) => m.name);
  const menusF = await Menu.find({ name: { $in: menuNames } });
  if (menusF.length === 0) {
    const newMenus = await Menu.create(menus);
    menuIds = newMenus.map((nm) => nm.id);
    console.log(`Creating Data \`Menu\` => ${menuIds}`);
  } else {
    menuIds = menusF.map((nm) => nm.id);
  }

  // add AccessRoleMenu
  const accessRoleMenus = menuIds.map((id) => ({
    accessRole: accessRoleId,
    menu: id,
  }));
  const accessRoleMenusF = await AccessRoleMenu.find({ accessRole: accessRoleId });
  if (accessRoleMenusF.length === 0) {
    const newAccessRoleMenu = await AccessRoleMenu.create(accessRoleMenus);

    console.log(`Creating Data \`AccessRoleMenu\` => ${newAccessRoleMenu.map((e) => e.id)}`);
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

  // add accounts
  // const account1 = { name: 'Account 1', accountNumber: '1-1111', category: 'Piutang', Desc: 'testing' };
  // const account2 = { name: 'Account 2', accountNumber: '1-1112', category: 'Piutang', Desc: 'testing' };
  // const newAccount1 = await Account.create(account1);
  // const newAccount2 = await Account.create(account2);

  // const heading = { name: 'Heading', accountNumber: '1-1113', category: 'Piutang', Desc: 'testing', subAccount: [newAccount1.id, newAccount2.id] };
  // await Account.create(heading);


})();
