/* eslint-disable no-restricted-syntax, no-await-in-loop */
const mongoose = require('mongoose');
const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { TransactionResetLog } = require('./transactionReset.model');
const { getResetSite, buildDeletePlan } = require('./transactionReset.rules');

/**
 * Permanently reset only the authenticated superadmin's site, keeping master records and access rights.
 * Raw collections intentionally include soft-deleted records and avoid per-document hooks/notifications.
 * All writes (including the audit receipt) commit together, or all roll back.
 * @param {Object} user - authenticated user from auth(), never client input
 * @param {string} confirmation
 * @returns {Promise<Object>} site and affected document counts
 */
const resetTransactions = async (user, confirmation) => {
  const siteId = getResetSite(user, confirmation);
  const site = new mongoose.Types.ObjectId(siteId);
  const performedBy = new mongoose.Types.ObjectId(user._id || user.id);
  const { db } = mongoose.connection;
  const session = await mongoose.startSession();
  let report;
  try {
    await session.withTransaction(async () => {
      // This also serializes concurrent resets of the same site. Never upsert a missing site.
      const existing = await db
        .collection('sites')
        .updateOne({ _id: site }, { $set: { updatedAt: new Date() } }, { session });
      if (!existing.matchedCount) throw new ApiError(httpStatus.NOT_FOUND, 'Site tidak ditemukan');
      const deletedCounts = {};
      for (const { collection, filter } of buildDeletePlan(site)) {
        const result = await db.collection(collection).deleteMany(filter, { session });
        deletedCounts[collection] = result.deletedCount;
      }
      const accounts = await db
        .collection('accounts')
        .updateMany(
          { site },
          { $set: { amount: 0, debit: 0, credit: 0, journals: [], isLocked: false, updatedAt: new Date() } },
          { session }
        );
      const formats = await db
        .collection('numberformats')
        .updateMany({ site }, [{ $set: { currentNumber: { $ifNull: ['$startNumber', 1] }, updatedAt: '$$NOW' } }], {
          session,
        });
      report = {
        site: siteId,
        deletedCounts,
        accountsReset: accounts.matchedCount,
        numberFormatsReset: formats.matchedCount,
      };
      await TransactionResetLog.create([{ ...report, site, performedBy }], { session });
    });
  } finally {
    await session.endSession();
  }
  logger.warn('Data transaksi site dihapus permanen', { ...report, performedBy: String(performedBy) });
  return report;
};

module.exports = { resetTransactions };
