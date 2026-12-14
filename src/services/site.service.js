const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { Site, User, AccessRole } = require('../models');
const { ACCESS_ROLE_DEFAULT } = require('../constant/roles');
const { Product } = require('../modules/product/product.model');
const { ProductCategory } = require('../modules/productCategory/productCategory.model');
const { Unit } = require('../modules/unit/unit.model');
const { PaymentMethod } = require('../modules/paymentMethod/paymentMethod.model');
const { Account } = require('../modules/account/account.model');
const { Contact } = require('../modules/contact/contact.model');
const { Sale } = require('../modules/sale/sale.model');
const ApiError = require('../utils/ApiError');
const logger = require('../config/logger');
const mapSequential = require('../utils/mapSequential');
const { assertPostableAccounts } = require('../modules/account/account.hierarchy');
const accountService = require('../modules/account/account.service');
const settingService = require('../modules/setting/setting.service');

const defaultProducts = [
  {
    name: 'Water',
    price: 1,
    category: 'Utility',
    external_code: 'water_utility',
    unit: 'm3',
    salesAccountCode: '4-10003',
    accountReceivableCode: '1-10103',
  },
  {
    name: 'Electric',
    price: 1,
    category: 'Utility',
    external_code: 'electric_utility',
    unit: 'kWh',
    salesAccountCode: '4-10002',
    accountReceivableCode: '1-10104',
  },
  {
    name: 'Service Charge',
    price: 1,
    category: 'IPL',
    external_code: 'ipl_sc',
    unit: 'Bulan',
    salesAccountCode: '4-10001',
    accountReceivableCode: '1-10101',
  },
  {
    name: 'Sinking Fund',
    price: 1,
    category: 'IPL',
    external_code: 'ipl_sf',
    unit: 'Bulan',
    salesAccountCode: '2-30000',
    accountReceivableCode: '1-10102',
  },
  {
    name: 'Installment',
    price: 0,
    category: 'Other',
    external_code: 'installment',
    unit: 'Bulan',
    salesAccountCode: null,
    accountReceivableCode: null,
  },
];

const defaultUnits = [
  { name: 'm3', description: 'Meter Kubik' },
  { name: 'kWh', description: 'Kilowatt Hour' },
  { name: 'Bulan', description: 'Bulan' },
];

const defaultPaymentMethods = [
  {
    name: 'Midtrans',
    external_id: '1',
    adminFee: 1940,
    isDefault: false,
    defaultAccountCode: '1-10005',
    feeAccountCode: '8-10002',
  },
  {
    name: 'BCA Virtual Account (API)',
    external_id: '2',
    adminFee: 0,
    isDefault: false,
    defaultAccountCode: '1-10004',
    feeAccountCode: null,
  },
  {
    name: 'Registered Virtual Account',
    external_id: '3',
    adminFee: 0,
    isDefault: false,
    defaultAccountCode: null,
    feeAccountCode: null,
  },
  {
    name: 'Company Bank Account',
    external_id: '4',
    adminFee: 0,
    isDefault: false,
    defaultAccountCode: null,
    feeAccountCode: null,
  },
  {
    // Pembayaran tagihan dari saldo Deposit Monthly proapps: mendebit liabilitas deposit, bukan kas.
    name: 'Deposit Unit',
    external_id: 'proapps-deposit',
    adminFee: 0,
    isDefault: false,
    defaultAccountCode: '2-40008',
    feeAccountCode: null,
  },
  {
    name: 'Installment',
    external_id: '999',
    adminFee: 0,
    isDefault: false,
    defaultAccountCode: null,
    feeAccountCode: null,
  },
];

const createDefaultUnits = async (siteId, session = null) => {
  const unitNames = defaultUnits.map((u) => u.name);
  const unitMap = {};

  let unitQuery = Unit.find({
    site: siteId,
    name: { $in: unitNames },
  });
  if (session) {
    unitQuery = unitQuery.session(session);
  }
  const existingUnits = await unitQuery;

  existingUnits.forEach((u) => {
    unitMap[u.name] = u._id;
  });

  await mapSequential(defaultUnits, async (uDef) => {
    if (!unitMap[uDef.name]) {
      const [createdUnit] = await Unit.create(
        [
          {
            site: siteId,
            name: uDef.name,
            description: uDef.description,
          },
        ],
        session ? { session } : {}
      );
      unitMap[uDef.name] = createdUnit._id;
    }
  });

  return unitMap;
};

const createDefaultProducts = async (siteId, session = null) => {
  const unitMap = await createDefaultUnits(siteId, session);

  const categoryNames = [...new Set(defaultProducts.map((p) => p.category))];
  const categoryMap = {};

  let catQuery = ProductCategory.find({
    site: siteId,
    name: { $in: categoryNames },
  });
  if (session) {
    catQuery = catQuery.session(session);
  }
  const existingCategories = await catQuery;

  existingCategories.forEach((cat) => {
    categoryMap[cat.name] = cat._id;
  });

  await mapSequential(categoryNames, async (catName) => {
    if (!categoryMap[catName]) {
      const [createdCat] = await ProductCategory.create(
        [
          {
            site: siteId,
            name: catName,
            description: `Kategori untuk ${catName}`,
            isActive: true,
          },
        ],
        session ? { session } : {}
      );
      categoryMap[catName] = createdCat._id;
    }
  });

  const productAccountCodes = [
    ...new Set(
      defaultProducts.reduce((acc, p) => {
        if (p.salesAccountCode) acc.push(p.salesAccountCode);
        if (p.accountReceivableCode) acc.push(p.accountReceivableCode);
        return acc;
      }, [])
    ),
  ];

  let accQuery = Account.find({
    site: siteId,
    accountNumber: { $in: productAccountCodes },
  });
  if (session) {
    accQuery = accQuery.session(session);
  }
  const accounts = await accQuery;
  await assertPostableAccounts(
    accounts.map((account) => account._id),
    { session }
  );

  const accountMap = new Map();
  accounts.forEach((acc) => {
    accountMap.set(acc.accountNumber, acc._id);
  });

  await mapSequential(defaultProducts, async (prod) => {
    let query = Product.findOne({ site: siteId, external_code: prod.external_code });
    if (session) {
      query = query.session(session);
    }
    const existing = await query;
    const unitId = prod.unit ? unitMap[prod.unit] || null : null;

    if (!existing) {
      await Product.create(
        [
          {
            site: siteId,
            productCategory: categoryMap[prod.category],
            unit: unitId,
            name: prod.name,
            external_code: prod.external_code,
            productType: 'service', // produk bawaan (utilitas, IPL, cicilan) adalah jasa
            sellingInfo: {
              isSold: true,
              unitPrice: prod.price !== undefined ? prod.price : 0,
              salesAccount: prod.salesAccountCode ? accountMap.get(prod.salesAccountCode) || null : null,
              accountReceivable: prod.accountReceivableCode ? accountMap.get(prod.accountReceivableCode) || null : null,
            },
          },
        ],
        session ? { session } : {}
      );
    } else if (!existing.unit && unitId) {
      existing.unit = unitId;
      await existing.save(session ? { session } : {});
    }
  });
};

const createDefaultPaymentMethods = async (siteId, session = null) => {
  const pmAccountCodes = [
    ...new Set(
      defaultPaymentMethods.reduce((acc, pm) => {
        if (pm.defaultAccountCode) acc.push(pm.defaultAccountCode);
        if (pm.feeAccountCode) acc.push(pm.feeAccountCode);
        return acc;
      }, [])
    ),
  ];

  let accQuery = Account.find({
    site: siteId,
    accountNumber: { $in: pmAccountCodes },
  });
  if (session) {
    accQuery = accQuery.session(session);
  }
  const accounts = await accQuery;
  await assertPostableAccounts(
    accounts.map((account) => account._id),
    { session }
  );

  const accountMap = new Map();
  accounts.forEach((acc) => {
    accountMap.set(acc.accountNumber, acc._id);
  });

  await mapSequential(defaultPaymentMethods, async (pm) => {
    let query = PaymentMethod.findOne({ site: siteId, external_id: pm.external_id });
    if (session) {
      query = query.session(session);
    }
    const existing = await query;
    if (!existing) {
      await PaymentMethod.create(
        [
          {
            site: siteId,
            name: pm.name,
            external_id: pm.external_id,
            adminFee: pm.adminFee,
            isDefault: pm.isDefault,
            defaultAccount: pm.defaultAccountCode ? accountMap.get(pm.defaultAccountCode) || null : null,
            feeAccount: pm.feeAccountCode ? accountMap.get(pm.feeAccountCode) || null : null,
          },
        ],
        session ? { session } : {}
      );
    } else {
      let updated = false;
      if (!existing.defaultAccount && pm.defaultAccountCode) {
        existing.defaultAccount = accountMap.get(pm.defaultAccountCode) || null;
        updated = true;
      }
      if (!existing.feeAccount && pm.feeAccountCode) {
        existing.feeAccount = accountMap.get(pm.feeAccountCode) || null;
        updated = true;
      }
      if (updated) {
        await existing.save(session ? { session } : {});
      }
    }
  });
};

const initSiteDefaults = async (siteId, session = null) => {
  await createDefaultUnits(siteId, session);
  await createDefaultProducts(siteId, session);
  await createDefaultPaymentMethods(siteId, session);
  await settingService.seedAccountMappings(siteId, { session, forceReset: true });
};

/**
 * Create a site
 * @param {Object} body
 * @param {Object} [body.superAdmin] - when given, a Super Admin user is created for the site in the same transaction
 * @param {string} body.superAdmin.name
 * @param {string} body.superAdmin.email
 * @param {string} body.superAdmin.password
 * @returns {Promise<Site|Object>} the site (with `superAdmin` summary when one was created)
 */
const createSite = async (body) => {
  if (body.accessKey && (await Site.isAccessKeyExist(body.accessKey))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Access Key already registered!');
  }
  if (body.external_site_id && (await Site.exists({ external_site_id: body.external_site_id }))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'External site ID already registered!');
  }

  const { superAdmin } = body;
  let superAdminRole = null;
  if (superAdmin) {
    if (await User.isEmailTaken(superAdmin.email.toLowerCase())) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Email already taken');
    }
    superAdminRole = await AccessRole.findOne({ isDefault: true, name: ACCESS_ROLE_DEFAULT.SUPERADMIN });
    if (!superAdminRole) {
      throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Default Super Admin role is not set up');
    }
  }

  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const [site] = await Site.create(
      [
        {
          name: body.name,
          accessKey: body.accessKey,
          external_site_id: body.external_site_id,
        },
      ],
      { session }
    );
    await accountService.migrateAccount(site, session);
    await initSiteDefaults(site._id, session);

    let createdUser = null;
    if (superAdmin) {
      // `create` with an array so the `session` option is honoured; the model hashes the password on save
      [createdUser] = await User.create(
        [
          {
            name: superAdmin.name,
            email: superAdmin.email,
            password: superAdmin.password,
            site: site._id,
            role: 'user',
            accessRole: [superAdminRole._id],
            isEmailVerified: true,
          },
        ],
        { session }
      );
    }

    await session.commitTransaction();
    logger.info('Site created', { siteId: site.id, superAdminId: createdUser?.id });
    if (!createdUser) return site;
    return { ...site.toJSON(), superAdmin: { id: createdUser.id, name: createdUser.name, email: createdUser.email } };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const getSiteById = async (id) => {
  const site = await Site.findById(id).exec();
  if (!site) return site;

  const [users, accounts, contacts, sales] = await Promise.all([
    User.countDocuments({ site: id }),
    Account.countDocuments({ site: id }),
    Contact.countDocuments({ site: id }),
    Sale.countDocuments({ site: id }),
  ]);

  return {
    ...site.toJSON(),
    summary: {
      users,
      accounts,
      contacts,
      sales,
    },
  };
};

/**
 * Query for sites
 * @param {Object} filter - Mongo filter
 * @param {Object} options - Query options
 * @returns {Promise<QueryResult>}
 */
const querySites = async (filter, options) => {
  const sites = await Site.paginate(filter, options);

  if (sites && sites.results) {
    sites.results = await Promise.all(
      sites.results.map(async (site) => {
        const [users, accounts, contacts, sales] = await Promise.all([
          User.countDocuments({ site: site.id }),
          Account.countDocuments({ site: site.id }),
          Contact.countDocuments({ site: site.id }),
          Sale.countDocuments({ site: site.id }),
        ]);

        return {
          ...site.toJSON(),
          summary: {
            users,
            accounts,
            contacts,
            sales,
          },
        };
      })
    );
  }

  return sites;
};

/**
 * Update a site
 * @param {ObjectId|string} siteId
 * @param {Object} body - `name`, `accessKey`, `external_site_id`; an empty string clears the optional fields
 * @returns {Promise<Site>}
 */
const updateSiteById = async (siteId, body) => {
  const site = await Site.findById(siteId);
  if (!site) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Site not found');
  }
  if (body.accessKey && (await Site.isAccessKeyExist(body.accessKey, site.id))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Access Key already registered!');
  }
  if (body.external_site_id && (await Site.exists({ external_site_id: body.external_site_id, _id: { $ne: site.id } }))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'External site ID already registered!');
  }

  ['name', 'accessKey', 'external_site_id'].forEach((field) => {
    if (body[field] === undefined) return;
    // the sparse unique index on `external_site_id` needs the field unset, not an empty string
    if (body[field] === '') site.set(field, undefined);
    else site.set(field, body[field]);
  });
  await site.save();
  return site;
};

const getSiteByToken = async (accessKey) => {
  return Site.findOne({ accessKey }).exec();
};

const getSiteByExternalSiteId = async (externalSiteId) => {
  return Site.findOne({ external_site_id: String(externalSiteId) }).exec();
};

const deleteSiteById = async (siteId) => {
  const site = await Site.findById(siteId);
  if (!site) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Site not found');
  }

  const hasUsers = await User.exists({ site: siteId });
  if (hasUsers) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak dapat menghapus site karena masih ada user yang terdaftar');
  }

  // Use optional chaining/try-catch for journal import in case it's not registered
  let hasJournals = false;
  if (mongoose.models.JournalTransaction) {
    hasJournals = await mongoose.models.JournalTransaction.exists({ site: siteId });
  } else {
    try {
      // eslint-disable-next-line global-require
      const { JournalTransaction } = require('../modules/journal/journal.model');
      hasJournals = await JournalTransaction.exists({ site: siteId });
    } catch (e) {
      // Ignored if journal module doesn't exist
    }
  }

  if (hasJournals) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tidak dapat menghapus site karena masih memiliki riwayat transaksi jurnal');
  }

  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const models = Object.keys(mongoose.models);
    // eslint-disable-next-line no-restricted-syntax
    for (const modelName of models) {
      const model = mongoose.models[modelName];
      if (model.schema.path('site') && modelName !== 'Site' && modelName !== 'User') {
        // eslint-disable-next-line no-await-in-loop
        await model.collection.deleteMany({ site: new mongoose.Types.ObjectId(siteId) }, { session });
      }
    }

    await Site.findByIdAndDelete(siteId).session(session);

    await session.commitTransaction();
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

module.exports = {
  createSite,
  getSiteById,
  getSiteByToken,
  getSiteByExternalSiteId,
  querySites,
  updateSiteById,
  deleteSiteById,
  initSiteDefaults,
  createDefaultUnits,
  createDefaultProducts,
  createDefaultPaymentMethods,
};
