const express = require('express');
const authRoute = require('./auth.route');
const userRoute = require('./user.route');
const siteRoute = require('./site.route');
const transactionRoute = require('./transaction.route');
const bankAccountRoute = require('./bankaccount.route');
const tenantRoute = require('./tenant.route');
const unitRoute = require('./unit.route');
const menuRoute = require('./menu.route');
const accessRoleRoute = require('./accessRole.route');
const productRoute = require('./product.route');

const docsRoute = require('./docs.route');
const config = require('../../config/config');
const JournalModule = require('../../modules/journal');
const AccountModule = require('../../modules/account');
const BankStatementModule = require('../../modules/bank-statement');
const CatgoryAccountModule = require('../../modules/categoryAccount');
const ReconModule = require('../../modules/recon');
const AccountingPeriodModule = require('../../modules/accountingPeriod');
const GeneralLedgerModule = require('../../modules/generalLedger');
const BalanceSheetModule = require('../../modules/balanceSheet');

const router = express.Router();

const defaultRoutes = [
  {
    path: '/auth',
    route: authRoute,
  },
  {
    path: '/users',
    route: userRoute,
  },
  {
    path: '/site',
    route: siteRoute,
  },
  {
    path: '/accounts',
    route: AccountModule.routes,
  },
  {
    path: '/category-accounts',
    route: CatgoryAccountModule.routes,
  },
  {
    path: '/transactions',
    route: transactionRoute,
  },
  {
    path: '/bank-accounts',
    route: bankAccountRoute,
  },
  {
    path: '/bank-statement',
    route: BankStatementModule.routes,
  },
  {
    path: '/bank-statements',
    route: BankStatementModule.routes,
  },
  {
    path: '/tenants',
    route: tenantRoute,
  },
  {
    path: '/units',
    route: unitRoute,
  },
  {
    path: '/access-role',
    route: accessRoleRoute,
  },
  {
    path: '/menus',
    route: menuRoute,
  },
  {
    path: '/products',
    route: productRoute,
  },
  {
    path: '/journal',
    route: JournalModule.routes,
  },
  {
    path: '/reconciliation',
    route: ReconModule.routes,
  },
  {
    path: '/accounting-periods',
    route: AccountingPeriodModule.routes,
  },
  {
    path: '/general-ledger',
    route: GeneralLedgerModule.routes,
  },
  {
    path: '/reports',
    route: BalanceSheetModule.routes,
  },
];

const devRoutes = [
  // routes available only in development mode
  {
    path: '/docs',
    route: docsRoute,
  },
];

defaultRoutes.forEach((route) => {
  router.use(route.path, route.route);
});

/* istanbul ignore next */
if (config.env === 'development') {
  devRoutes.forEach((route) => {
    router.use(route.path, route.route);
  });
}

module.exports = router;
