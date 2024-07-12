/* eslint-disable no-console */
const { Token } = require('./token.model');
const { User } = require('./user.model');
const { Site } = require('./site.model');
const { AccessRole } = require('./accessRole.model');
const { Menu } = require('./menu.model');
const { AccessRoleMenu } = require('./accessRoleMenu.model');
const { Account } = require('./account.model');
const { Product } = require('./product.model');
const { Transaction } = require('./transaction.model');
const { TransactionDetail } = require('./transactionDetail.model');

module.exports = {
  Token,
  User,
  Site,
  AccessRole,
  Menu,
  AccessRoleMenu,
  Account,
  Transaction,
  TransactionDetail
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

  // add products
  let productIds;
  const products = [
    { name: 'Service Charge', isIPL: true, account: "668b9fd8306b437099b8f4d9", price: 22000 },
    { name: 'Sink Fund', isIPL: true, account: "668b9fd8306b437099b8f4d9", price: 5000 },
    { name: 'Water', isUtility: true, account: "668c3668658e42e90e8bec70", price: 12550.00 },
    { name: 'Electric', isUtility: true, account: "668c3668658e42e90e8bec70", price: 1699.53 },
    { name: 'Revitilisasi', isOther: true, account: "668c3680658e42e90e8bec72", price: 5500.00 },
  ];
  const productName = products.map((p) => p.name);
  const productF = await Product.find({ name: { $in: productName } });
  if (productF.length === 0) {
    const newProduct = await Product.create(products);
    productIds = newProduct.map((np) => np.id);
    console.log(`Creating Data \`Products\` => ${productIds}`);
  } else {
    productIds = productF.map((np) => np.id);
  }
})();
