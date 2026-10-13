const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { Site, User } = require('../models');
const { Account } = require('../modules/account/account.model');
const { Contact } = require('../modules/contact/contact.model');
const { Sale } = require('../modules/sale/sale.model');
const ApiError = require('../utils/ApiError');
const accountService = require('../modules/account/account.service');

/**
 * Create a site
 * @param {Object} body
 * @returns {Promise<Site>}
 */
const createSite = async (body) => {
  if (body.accessKey && (await Site.isAccessKeyExist(body.accessKey))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Access Key already registered!');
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

    await session.commitTransaction();
    return site;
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
    for (const modelName of models) {
      const model = mongoose.models[modelName];
      if (model.schema.path('site') && modelName !== 'Site' && modelName !== 'User') {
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
  deleteSiteById,
};
