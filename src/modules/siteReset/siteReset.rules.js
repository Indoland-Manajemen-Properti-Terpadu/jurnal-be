const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const {
  assertSuperadmin,
  getAuthenticatedSite,
  TRANSACTION_COLLECTIONS,
} = require('../transactionReset/transactionReset.rules');

const RESET_SITE_CONFIRMATION = 'RESET SITE';
const MASTER_COLLECTIONS = [
  'accounts',
  'contacts',
  'contactgroups',
  'products',
  'productcategories',
  'units',
  'paymentmethods',
  'paymentterms',
  'companyprofiles',
  'approvalrules',
  'approvalgrants',
  'taxes',
  'accountmappings',
  'numberformats',
  'generalsettings',
  'pendingchangesettings',
  'warehouses',
  'warehouseminstocks',
  'warehouseauditlogs',
  'departments',
  'tags',
  'configs',
  'medias',
  'importbatches',
];

const getFactoryResetSite = (user, confirmation) => {
  assertSuperadmin(user);
  if (confirmation !== RESET_SITE_CONFIRMATION) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Ketik ${RESET_SITE_CONFIRMATION} untuk mengonfirmasi reset penuh site`);
  }
  return getAuthenticatedSite(user);
};

const buildFactoryDeletePlan = (site) => [
  ...[...TRANSACTION_COLLECTIONS, ...MASTER_COLLECTIONS].map((collection) => ({ collection, filter: { site } })),
  { collection: 'purchasesequences', filter: { _id: { $regex: `^${site}:` } } },
  { collection: 'assetreportcounters', filter: { _id: { $regex: `^${site}:` } } },
];

module.exports = { RESET_SITE_CONFIRMATION, MASTER_COLLECTIONS, getFactoryResetSite, buildFactoryDeletePlan };
