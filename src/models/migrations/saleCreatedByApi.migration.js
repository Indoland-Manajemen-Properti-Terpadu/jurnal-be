/* eslint-disable no-console */
const { Sale } = require('../../modules/sale/sale.model');
const { JournalAuditLog } = require('../../modules/journal/journalAuditLog.model');
const { API_ACTOR } = require('../../constant/actor');

/**
 * Flag `createdByApi` on sales created before the flag existed, so they get the same delete/void
 * protection as new ones. A sale counts as API-created when it has an externalId (pushed by the
 * external app) or when its item journals were created by the API actor. Safe to run repeatedly.
 */
const migrate = async () => {
  try {
    const byExternalId = await Sale.updateMany(
      { createdByApi: { $ne: true }, externalId: { $type: 'string' } },
      { $set: { createdByApi: true } }
    );

    const journalIds = await JournalAuditLog.distinct('journal', { action: 'CREATE', performedBy: API_ACTOR });
    const byJournal = journalIds.length
      ? await Sale.updateMany(
          { createdByApi: { $ne: true }, 'items.journalTransaction': { $in: journalIds } },
          { $set: { createdByApi: true } }
        )
      : { modifiedCount: 0 };

    const total = byExternalId.modifiedCount + byJournal.modifiedCount;
    if (total > 0) console.log(`Migration: flagged ${total} sales as created by API.`);
  } catch (e) {
    console.error('Error migrating sale createdByApi:', e);
  }
};

module.exports = { migrate };
