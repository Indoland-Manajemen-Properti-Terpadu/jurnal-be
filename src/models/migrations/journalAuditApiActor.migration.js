/* eslint-disable no-console */
const { JournalAuditLog } = require('../../modules/journal/journalAuditLog.model');
const { API_ACTOR, LEGACY_API_ACTOR } = require('../../constant/actor');

/**
 * Journal audit logs written for the external app used to store `performedBy: 'API'`.
 * Rename it to the current actor value. Safe to run repeatedly.
 */
const migrate = async () => {
  try {
    const result = await JournalAuditLog.updateMany({ performedBy: LEGACY_API_ACTOR }, { $set: { performedBy: API_ACTOR } });
    if (result.modifiedCount > 0) {
      console.log(
        `Migration: renamed performedBy '${LEGACY_API_ACTOR}' to '${API_ACTOR}' on ${result.modifiedCount} journal audit logs.`
      );
    }
  } catch (e) {
    console.error('Error migrating journal audit log API actor:', e);
  }
};

module.exports = { migrate };
