/* eslint-disable no-restricted-syntax, no-await-in-loop */
const mongoose = require('mongoose');
const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const logger = require('../../config/logger');
const { ACCESS_ROLE_DEFAULT } = require('../../constant/roles');
const siteService = require('../../services/site.service');
const accountService = require('../account/account.service');
const { TransactionResetLog } = require('../transactionReset/transactionReset.model');
const { getFactoryResetSite, buildFactoryDeletePlan } = require('./siteReset.rules');

/**
 * Reset site transactions, master data, other users, and custom roles; recreate new-site defaults atomically.
 * Keep only the site identity, acting superadmin, shared catalogs and security/reset audit history.
 * @param {Object} user - authenticated user, never a caller-supplied site/principal
 * @param {string} confirmation - RESET SITE
 * @returns {Promise<Object>} deletion counts and initialization status
 */
const resetSite = async (user, confirmation) => {
  const siteId = getFactoryResetSite(user, confirmation);
  const site = new mongoose.Types.ObjectId(siteId);
  const performedBy = new mongoose.Types.ObjectId(user._id || user.id);
  const { db } = mongoose.connection;
  const session = await mongoose.startSession();
  let report;
  try {
    await session.withTransaction(async () => {
      const existing = await db
        .collection('sites')
        .updateOne({ _id: site }, { $set: { updatedAt: new Date() } }, { session });
      if (!existing.matchedCount) throw new ApiError(httpStatus.NOT_FOUND, 'Site tidak ditemukan');
      const defaultRole = await db
        .collection('accessroles')
        .findOne({ name: ACCESS_ROLE_DEFAULT.SUPERADMIN, isDefault: true }, { session, projection: { _id: 1 } });
      if (!defaultRole) throw new ApiError(httpStatus.CONFLICT, 'Role Super Admin bawaan belum tersedia');
      const otherUsers = await db
        .collection('users')
        .find({ site, _id: { $ne: performedBy } }, { session, projection: { _id: 1 } })
        .toArray();
      const customRoles = await db
        .collection('accessroles')
        .find({ site, isDefault: { $ne: true } }, { session, projection: { _id: 1, menuAccessRolePermission: 1 } })
        .toArray();
      const roleIds = customRoles.map((role) => role._id);
      // Fail closed for corrupt cross-site role assignments rather than break another tenant's permissions.
      const sharedRole = await db
        .collection('users')
        .findOne({ site: { $ne: site }, accessRole: { $in: roleIds } }, { session, projection: { _id: 1 } });
      if (sharedRole) throw new ApiError(httpStatus.CONFLICT, 'Role custom site masih digunakan oleh user site lain');
      const permissionIds = customRoles.flatMap((role) => role.menuAccessRolePermission || []);
      const otherRoles = await db
        .collection('accessroles')
        .find(
          { _id: { $nin: roleIds }, menuAccessRolePermission: { $in: permissionIds } },
          { session, projection: { menuAccessRolePermission: 1 } }
        )
        .toArray();
      const sharedPermissions = new Set(otherRoles.flatMap((role) => role.menuAccessRolePermission || []).map(String));
      const exclusivePermissions = permissionIds.filter((id) => !sharedPermissions.has(String(id)));
      const deletedCounts = {};
      for (const { collection, filter } of buildFactoryDeletePlan(site)) {
        const result = await db.collection(collection).deleteMany(filter, { session });
        deletedCounts[collection] = result.deletedCount;
      }
      const related = [
        { collection: 'tokens', filter: { user: { $in: otherUsers.map((item) => item._id) } } },
        { collection: 'users', filter: { site, _id: { $ne: performedBy } } },
        { collection: 'accessroles', filter: { site, _id: { $in: roleIds }, isDefault: { $ne: true } } },
        { collection: 'menuaccessrolepermissions', filter: { _id: { $in: exclusivePermissions } } },
      ];
      for (const { collection, filter } of related) {
        const result = await db.collection(collection).deleteMany(filter, { session });
        deletedCounts[collection] = result.deletedCount;
      }
      const actor = await db.collection('users').updateOne(
        {
          _id: performedBy,
          site,
          isActive: { $ne: false },
          $or: [{ role: 'superadmin' }, { accessRole: defaultRole._id }],
        },
        { $set: { accessRole: [defaultRole._id], updatedAt: new Date() } },
        { session }
      );
      if (!actor.matchedCount)
        throw new ApiError(httpStatus.FORBIDDEN, 'Superadmin pelaksana tidak lagi aktif pada site ini');
      await accountService.migrateAccount(site, session);
      await siteService.initSiteDefaults(site, session);
      report = { site: siteId, mode: 'SITE', deletedCounts, defaultsCreated: true };
      await TransactionResetLog.create([{ ...report, site, performedBy, accountsReset: 0, numberFormatsReset: 0 }], {
        session,
      });
    });
  } finally {
    await session.endSession();
  }
  logger.warn('Site direset penuh ke kondisi awal', { ...report, performedBy: String(performedBy) });
  return report;
};

module.exports = { resetSite };
