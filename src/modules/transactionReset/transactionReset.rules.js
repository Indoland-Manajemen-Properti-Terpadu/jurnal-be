const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { isUnrestricted } = require('../../utils/permissionRights');

const RESET_CONFIRMATION = 'RESET TRANSACTIONS';

// Explicit allowlist: never discover collections dynamically or delete master data by exclusion.
const TRANSACTION_COLLECTIONS = [
  'purchaserequests',
  'purchaseorders',
  'purchaseorderpricechanges',
  'goodsreceipts',
  'purchasebills',
  'purchasepaymentrequests',
  'purchasepayments',
  'purchasereturns',
  'purchaseactivities',
  'salequotes',
  'saleorders',
  'sales',
  'salepayments',
  'salereturns',
  'expenses',
  'expensepayments',
  'journaltransactions',
  'journaltransactiondetails',
  'journalauditlogs',
  'journalnumbers',
  'journaltransactionsequences',
  'pendingchanges',
  'assets',
  'assetreports',
  'budgets',
  'accountdrafts',
  'accountdraftlogs',
  'bankstatements',
  'reconciliationmatches',
  'accountingperiods',
  'pettycashfunds',
  'pettycashvouchers',
  'pettycashcounts',
  'pettycashadvances',
  'pettycashreimbursements',
  'pettycashcashbooks',
  'pettycashattachments',
  'pettycashevidences',
  'pettycashuserrestrictions',
  'pettycashsequences',
  'pettycashauditlogs',
  'stockbalances',
  'stockmovements',
  'stocktransfers',
  'stockopnames',
  'notifications',
  'idempotencykeys',
];

const assertSuperadmin = (user) => {
  if (!user || user.isApiToken || !isUnrestricted(user)) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Reset transaksi hanya dapat dilakukan oleh superadmin');
  }
};

const getAuthenticatedSite = (user) => {
  assertSuperadmin(user);
  const { site } = user;
  const value = typeof site?.toHexString === 'function' ? site.toHexString() : site?._id || site?.id || site;
  if (!value || !/^[a-f\d]{24}$/i.test(String(value))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Site user tidak valid');
  }
  return String(value);
};

const getResetSite = (user, confirmation) => {
  assertSuperadmin(user);
  if (confirmation !== RESET_CONFIRMATION) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Ketik ${RESET_CONFIRMATION} untuk mengonfirmasi reset transaksi`);
  }
  return getAuthenticatedSite(user);
};

const buildDeletePlan = (site) => [
  ...TRANSACTION_COLLECTIONS.map((collection) => ({ collection, filter: { site } })),
  { collection: 'importbatches', filter: { site, kind: 'JOURNAL' } },
  // These counters have string IDs, no site field. Include the separator to avoid matching another site.
  { collection: 'purchasesequences', filter: { _id: { $regex: `^${site}:` } } },
  { collection: 'assetreportcounters', filter: { _id: { $regex: `^${site}:` } } },
];

module.exports = {
  RESET_CONFIRMATION,
  TRANSACTION_COLLECTIONS,
  assertSuperadmin,
  getAuthenticatedSite,
  getResetSite,
  buildDeletePlan,
};
