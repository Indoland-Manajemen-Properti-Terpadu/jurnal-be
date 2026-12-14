/** Targeted, idempotent permission repair. Default is read-only; use --apply to commit. */
const mongoose = require('mongoose');
const config = require('../src/config/config');
const logger = require('../src/config/logger');
const { syncResetPermissions } = require('./lib/syncResetPermissions');

const main = async () => {
  if (process.argv.slice(2).some((arg) => arg !== '--apply'))
    throw new Error('Usage: node scripts/sync-reset-permissions.js [--apply]');
  const apply = process.argv.includes('--apply');
  // No models imported: no indexes, automatic migrations, or unrelated data writes.
  await mongoose.connect(config.mongoose.url, { ...config.mongoose.options, autoIndex: false });
  let session;
  try {
    let report;
    if (apply) {
      session = await mongoose.startSession();
      await session.withTransaction(async () => {
        report = await syncResetPermissions(mongoose.connection.db, session, { apply });
      });
    } else {
      report = await syncResetPermissions(mongoose.connection.db, null);
    }
    logger.info(`Reset permissions sync: ${JSON.stringify(report)}`);
  } finally {
    if (session) await session.endSession();
    await mongoose.disconnect();
  }
};

main().catch(() => {
  // Connection errors may contain credentials; never print the raw error/URI.
  logger.error('Reset permissions sync failed; check connectivity and the unique default Super Admin role');
  process.exitCode = 1;
});
