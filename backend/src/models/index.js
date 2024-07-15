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
const { ReconciliationDetail } = require('./reconciliationDetail.model');

module.exports = {
  Token,
  User,
  Site,
  AccessRole,
  Menu,
  AccessRoleMenu,
  Account,
  Transaction,
  ReconciliationDetail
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

  // // add products
  // let accountIds;
  // const accounts = [{ name: 'Pendapatan' }, { name: 'Utility' }, { name: 'IPL' }, { name: 'Other' }];
  // const accountName = accounts.map((p) => p.name);
  // const accountF = await Account.find({ name: { $in: accountName } });
  // if (accountF.length === 0) {
  //   const newaccount = await Account.create(accounts);
  //   accountIds = newaccount.map((np) => np.id);
  //   console.log(`Creating Data \`accounts\` => ${accountIds}`);
  // } else {
  //   accountIds = accountF.map((np) => np.id);
  // }
  // const accountUtility = await Account.findOne({ name: 'Utility' });
  // const accountIPL = await Account.findOne({ name: 'IPL' });
  // const accountOther = await Account.findOne({ name: 'Other' });

  // // add products
  // let productIds;
  // const products = [
  //   { name: 'Service Charge', isIPL: true, account: accountIPL.id, price: 22000 },
  //   { name: 'Sink Fund', isIPL: true, account: accountIPL.id, price: 5000 },
  //   { name: 'Water', isUtility: true, account: accountUtility.id, price: 12550.0 },
  //   { name: 'Electric', isUtility: true, account: accountUtility.id, price: 1699.53 },
  //   { name: 'Revitilisasi', isOther: true, account: accountOther.id, price: 5500.0 },
  // ];
  // const productName = products.map((p) => p.name);
  // const productF = await Product.find({ name: { $in: productName } });
  // if (productF.length === 0) {
  //   const newProduct = await Product.create(products);
  //   productIds = newProduct.map((np) => np.id);
  //   console.log(`Creating Data \`Products\` => ${productIds}`);
  // } else {
  //   productIds = productF.map((np) => np.id);
  // }

  // // create transaction
  // let utilityProductsIds;
  // const utilityProducts = await Product.find({ isUtility: true });
  // utilityProductsIds = utilityProducts.map((np) => np.id);

  // let iplProductsIds;
  // const iplProducts = await Product.find({ isIPL: true });
  // iplProductsIds = iplProducts.map((np) => np.id);

  // let otherProductsIds;
  // const otherProducts = await Product.find({ isOther: true });
  // otherProductsIds = otherProducts.map((np) => np.id);

  // const accountPendapatan = await Account.findOne({ name: 'Pendapatan' })

  // let transactionIds;
  // const transactions = [
  //   { orderId: 'INV-Utility-01', products: utilityProductsIds, paymentAccount: accountPendapatan.id },
  //   { orderId: 'INV-IPL-01', products: iplProductsIds, paymentAccount: accountPendapatan.id  },
  //   { orderId: 'INV-Other-01', products: otherProductsIds, paymentAccount: accountPendapatan.id  },
  // ];
  // const transactionName = transactions.map((p) => p.name);
  // const transactionF = await Transaction.find({ name: { $in: transactionName } });
  // if (transactionF.length === 0) {
  //   const newtransaction = await Transaction.create(transactions);
  //   transactionIds = newtransaction.map((np) => np.id);
  //   console.log(`Creating Data \`transactions\` => ${transactionIds}`);
  // } else {
  //   transactionIds = transactionF.map((np) => np.id);
  // }

  // const filter = {
  //   _id: accountPendapatan._id
  // }
  // const update = {
  //   $inc: {amount: 2000}
  // }
  // transactionIds.map(async (i) => {
  //   await Account.findByIdAndUpdate(filter, update)
  // })
})();
