/* eslint-disable no-console */
/**
 * Move postings and references of head accounts to a general sub account (see headAccount.migration.js).
 *
 *   npm run migrate:head-accounts                      dry run: prints the report, changes nothing
 *   npm run migrate:head-accounts -- --apply           applies the migration (one transaction per site)
 *   npm run migrate:head-accounts -- --site=<siteId>   only one site
 *
 * Back up the database before --apply, then set ENFORCE_POSTABLE_ACCOUNTS=true.
 */
const mongoose = require('mongoose');
const config = require('../src/config/config');
const { migrate } = require('../src/models/migrations/headAccount.migration');

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const siteArg = args.find((arg) => arg.startsWith('--site='));

mongoose
  .connect(config.mongoose.url, config.mongoose.options)
  .then(async () => {
    const reports = await migrate({ dryRun: !apply, siteId: siteArg ? siteArg.split('=')[1] : null });
    console.log(JSON.stringify(reports, null, 2));
    const heads = reports.reduce((sum, r) => sum + r.heads.length, 0);
    console.log(
      apply ? `Applied: ${heads} head account(s) moved.` : `Dry run: ${heads} head account(s) would be moved. Use --apply.`
    );
    process.exit(0);
  })
  .catch((err) => {
    console.error('Head account migration failed:', err);
    process.exit(1);
  });
