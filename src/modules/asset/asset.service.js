const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { Asset } = require('./asset.model');
const ApiError = require('../../utils/ApiError');

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Upsert the asset snapshots pushed by proapps.
 * @param {string} siteId
 * @param {Object[]} assets
 * @param {boolean} full - soft delete the site's assets that are not in `assets`
 * @returns {Promise<{upserted: number, updated: number, removed: number}>}
 */
const syncAssets = async (siteId, assets, full = false) => {
  const site = new mongoose.Types.ObjectId(siteId);
  const syncedAt = new Date();
  let upserted = 0;
  let updated = 0;

  if (assets.length > 0) {
    const result = await Asset.collection.bulkWrite(
      assets.map((asset) => ({
        updateOne: {
          filter: { site, externalId: asset.externalId, deleted: false },
          update: {
            $set: { ...asset, site, syncedAt, updatedAt: syncedAt },
            $setOnInsert: { createdAt: syncedAt, deleted: false },
          },
          upsert: true,
        },
      }))
    );
    upserted = result.upsertedCount;
    updated = result.matchedCount;
  }

  let removed = 0;
  if (full) {
    const result = await Asset.updateMany(
      { site, deleted: false, externalId: { $nin: assets.map((asset) => asset.externalId) } },
      { $set: { deleted: true, deletedAt: syncedAt } }
    );
    removed = result.modifiedCount;
  }

  return { upserted, updated, removed };
};

const getAssets = async (siteId, { page = 1, limit = 10, search, category, status, sortBy = 'createdAt', sortOrder = 'desc' }) => {
  const filter = { site: new mongoose.Types.ObjectId(siteId) };

  if (status) filter.status = status;
  if (category) filter.categoryCode = category;
  if (search) {
    const regex = { $regex: escapeRegex(String(search)), $options: 'i' };
    filter.$or = [{ name: regex }, { code: regex }];
  }

  const [data, total] = await Promise.all([
    Asset.find(filter)
      .sort({ [sortBy]: sortOrder === 'asc' ? 1 : -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select('-schedule'),
    Asset.countDocuments({ ...filter, deleted: false }),
  ]);

  return { data, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } };
};

const getAssetById = async (assetId, siteId) => {
  const asset = await Asset.findOne({ _id: assetId, site: siteId });
  if (!asset) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Aset tidak ditemukan');
  }
  return asset;
};

/**
 * Totals of the site's assets. Disposed assets are left out of the money totals.
 */
const getSummary = async (siteId) => {
  const rows = await Asset.aggregate([
    { $match: { site: new mongoose.Types.ObjectId(siteId), deleted: false } },
    {
      $group: {
        _id: '$status',
        count: { $sum: 1 },
        cost: { $sum: '$acquisitionCost' },
        accumulated: { $sum: '$accumulatedDepreciation' },
        bookValue: { $sum: '$netBookValue' },
      },
    },
  ]);

  const counts = { active: 0, fully_depreciated: 0, disposed: 0 };
  const totals = { totalAcquisitionCost: 0, totalAccumulatedDepreciation: 0, totalNetBookValue: 0 };
  rows.forEach((row) => {
    counts[row._id] = row.count;
    if (row._id !== 'disposed') {
      totals.totalAcquisitionCost += row.cost;
      totals.totalAccumulatedDepreciation += row.accumulated;
      totals.totalNetBookValue += row.bookValue;
    }
  });

  return { ...totals, counts };
};

module.exports = { syncAssets, getAssets, getAssetById, getSummary };
