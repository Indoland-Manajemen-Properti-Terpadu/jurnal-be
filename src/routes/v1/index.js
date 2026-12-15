const express = require('express');
const authRoute = require('./auth.route');
const userRoute = require('./user.route');
const siteRoute = require('./site.route');
const siteManagementRoute = require('./siteManagement.route');
const menuRoute = require('./menu.route');
const accessRoleRoute = require('./accessRole.route');
const rbacAuditLogRoute = require('./rbacAuditLog.route');

const docsRoute = require('./docs.route');
const config = require('../../config/config');
const JournalModule = require('../../modules/journal');
const AccountModule = require('../../modules/account');
const CatgoryAccountModule = require('../../modules/categoryAccount');
const AccountingPeriodModule = require('../../modules/accountingPeriod');
const GeneralLedgerModule = require('../../modules/generalLedger');
const AgingReportModule = require('../../modules/agingReport');
const BalanceSheetModule = require('../../modules/balanceSheet');
const ProfitLossModule = require('../../modules/profitLoss');
const TrialBalanceModule = require('../../modules/trialBalance');
const EquityChangeModule = require('../../modules/equityChange');
const CashFlowModule = require('../../modules/cashFlow');
const BankReconciliationModule = require('../../modules/bankReconciliation');
const ContactModule = require('../../modules/contact');
const UnitModule = require('../../modules/unit');
const TaxModule = require('../../modules/tax');
const ProductCategoryModule = require('../../modules/productCategory');
const ProductModule = require('../../modules/product');
const TagModule = require('../../modules/tag');
const AssetModule = require('../../modules/asset');
const AssetReportModule = require('../../modules/assetReport');
const WarehouseModule = require('../../modules/warehouse');
const StockModule = require('../../modules/stock');
const PaymentTermModule = require('../../modules/paymentTerm');
const DepartmentModule = require('../../modules/department');
const CompanyProfileModule = require('../../modules/companyProfile');
const PaymentMethodModule = require('../../modules/paymentMethod');
const SettingModule = require('../../modules/setting');
const SaleModule = require('../../modules/sale');
const SalePaymentModule = require('../../modules/salePayment');
const SaleQuoteModule = require('../../modules/saleQuote');
const SaleOrderModule = require('../../modules/saleOrder');
const SaleReturnModule = require('../../modules/saleReturn');
const PurchaseRequestModule = require('../../modules/purchaseRequest');
const PurchaseOrderModule = require('../../modules/purchaseOrder');
const GoodsReceiptModule = require('../../modules/goodsReceipt');
const PurchaseBillModule = require('../../modules/purchaseBill');
const PurchasePaymentModule = require('../../modules/purchasePayment');
const ExpenseModule = require('../../modules/expense');
const BudgetModule = require('../../modules/budget');
const PurchaseReturnModule = require('../../modules/purchaseReturn');
const PurchaseDashboardModule = require('../../modules/purchaseDashboard');
const purchaseSignatureRoutes = require('../../modules/purchase/purchaseSignature.routes');
const ApprovalModule = require('../../modules/approval');
const pendingChangeRoute = require('../../modules/pendingChange/pendingChange.routes');
const BackupModule = require('../../modules/backup');
const PettyCashModule = require('../../modules/pettyCash');
const NotificationModule = require('../../modules/notification');
const sidebarBadgeRoute = require('../../modules/sidebarBadge/sidebarBadge.routes');

const router = express.Router();

const defaultRoutes = [
  {
    path: '/auth',
    route: authRoute,
  },
  {
    path: '/pending-changes',
    route: pendingChangeRoute,
  },
  {
    path: '/sidebar-badges',
    route: sidebarBadgeRoute,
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
    path: '/site-management',
    route: siteManagementRoute,
  },
  {
    path: '/accounts',
    route: AccountModule.routes,
  },
  {
    path: '/budgets',
    route: BudgetModule.routes,
  },
  {
    path: '/category-accounts',
    route: CatgoryAccountModule.routes,
  },
  {
    path: '/access-role',
    route: accessRoleRoute,
  },
  {
    path: '/rbac-audit-logs',
    route: rbacAuditLogRoute,
  },
  {
    path: '/menus',
    route: menuRoute,
  },
  {
    path: '/contacts',
    route: ContactModule.routes,
  },
  {
    path: '/units',
    route: UnitModule.routes,
  },
  {
    path: '/warehouses',
    route: WarehouseModule.routes,
  },
  {
    path: '/stock',
    route: StockModule.routes,
  },
  {
    path: '/taxes',
    route: TaxModule.routes,
  },
  {
    path: '/product-categories',
    route: ProductCategoryModule.routes,
  },
  {
    path: '/products',
    route: ProductModule.routes,
  },
  {
    path: '/journal',
    route: JournalModule.routes,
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
    route: AgingReportModule.routes,
  },
  {
    path: '/reports',
    route: BalanceSheetModule.routes,
  },
  {
    path: '/reports',
    route: ProfitLossModule.routes,
  },
  {
    path: '/reports',
    route: TrialBalanceModule.routes,
  },
  {
    path: '/reports',
    route: EquityChangeModule.routes,
  },
  {
    path: '/reports',
    route: CashFlowModule.routes,
  },
  {
    path: '/notifications',
    route: NotificationModule.routes,
  },
  {
    path: '/tags',
    route: TagModule.routes,
  },
  {
    path: '/assets',
    route: AssetModule.routes,
  },
  {
    path: '/asset-reports',
    route: AssetReportModule.routes,
  },
  {
    path: '/payment-terms',
    route: PaymentTermModule.routes,
  },
  {
    path: '/payment-methods',
    route: PaymentMethodModule.routes,
  },
  {
    // Settings > Payment Term; /payment-terms above stays for older clients
    path: '/settings/payment-terms',
    route: PaymentTermModule.routes,
  },
  // before '/settings', which would take the path first
  {
    path: '/settings/company-profile',
    route: CompanyProfileModule.routes,
  },
  {
    path: '/settings/opname-accounts',
    route: StockModule.opnameAccountsRouter,
  },
  {
    path: '/settings',
    route: SettingModule.routes,
  },
  {
    path: '/sales',
    route: SaleModule.routes,
  },
  {
    path: '/sale-payments',
    route: SalePaymentModule.routes,
  },
  {
    path: '/sale-quotes',
    route: SaleQuoteModule.routes,
  },
  {
    path: '/sale-orders',
    route: SaleOrderModule.routes,
  },
  {
    path: '/sale-returns',
    route: SaleReturnModule.routes,
  },
  {
    path: '/departments',
    route: DepartmentModule.routes,
  },
  {
    path: '/purchase-requests',
    route: PurchaseRequestModule.routes,
  },
  {
    path: '/purchase-orders',
    route: PurchaseOrderModule.routes,
  },
  {
    path: '/goods-receipts',
    route: GoodsReceiptModule.routes,
  },
  {
    path: '/purchase-bills',
    route: PurchaseBillModule.routes,
  },
  {
    path: '/purchase-payment-requests',
    route: PurchasePaymentModule.paymentRequest.routes,
  },
  {
    path: '/purchase-payments',
    route: PurchasePaymentModule.routes,
  },
  {
    path: '/expenses',
    route: ExpenseModule.routes,
  },
  {
    path: '/purchase-returns',
    route: PurchaseReturnModule.routes,
  },
  {
    path: '/purchase-dashboard',
    route: PurchaseDashboardModule.routes,
  },
  {
    path: '/purchase-signatures',
    route: purchaseSignatureRoutes,
  },
  {
    path: '/approval-rules',
    route: ApprovalModule.routes,
  },
  {
    path: '/backups',
    route: BackupModule.routes,
  },
  {
    path: '/petty-cash',
    route: PettyCashModule.routes,
  },
  {
    path: '/',
    route: BankReconciliationModule.routes,
  },
];

const devRoute = require('./dev.route');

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

// Deployed dev/staging run Node in production mode; expose only this guarded router by explicit opt-in.
if (config.env === 'development' || config.enableSiteReset) {
  router.use('/dev', devRoute);
}

module.exports = router;
