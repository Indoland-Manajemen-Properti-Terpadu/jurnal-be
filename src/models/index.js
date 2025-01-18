/* eslint-disable no-console */
const { Token } = require('./token.model');
const { User } = require('./user.model');
const { Site } = require('./site.model');
// const { Account } = require('./account.model');
const { Product } = require('./product.model');
const { Transaction } = require('./transaction.model');
const { ReconciliationDetail } = require('./reconciliationDetail.model');
const { Unit } = require('./unit.model');
const { AccessRole, Menu, MenuAccessRolePermission, UserAccessRole } = require('./roleMenus');
const { AppRoute } = require('./appRoutes.model');
const { GeneralLedger } = require('./generalLedger.model');
const { GeneralLedgerAccount } = require('./generalLedgerAccount.model');
// const { Tenant } = require('./tenant.model');

module.exports = {
  Token,
  User,
  Site,
  AccessRole,
  Menu,
  // Account,
  Transaction,
  ReconciliationDetail,
  Product,
  MenuAccessRolePermission,
  UserAccessRole,
  Unit,
  AppRoute,
  GeneralLedger,
  GeneralLedgerAccount,
};

require('./migrations');
