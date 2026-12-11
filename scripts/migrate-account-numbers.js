/* eslint-disable no-console */
/* eslint-disable no-await-in-loop */
/**
 * Renumber the 2-xxxxx accounts of existing sites (see account.renumber.js): 2-4 -> 2-1, 2-1 -> 2-2, 2-2 -> 2-3,
 * 2-3 -> 2-4. Accounts are referenced by id, so journals, mappings and products follow automatically.
 *
 *   npm run migrate:account-numbers                    dry run: prints the report, changes nothing
 *   npm run migrate:account-numbers -- --apply         applies it (two phases, so the unique index never clashes)
 *   npm run migrate:account-numbers -- --site=<siteId> only one site
 *
 * Run it once, before or together with the deploy that ships the new chart of accounts. Back up first.
 */
const mongoose = require('mongoose');
const config = require('../src/config/config');
const { renumberLiabilityAccount } = require('../src/modules/account/account.renumber');

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const siteArg = args.find((arg) => arg.startsWith('--site='));

mongoose
  .connect(config.mongoose.url, config.mongoose.options)
  .then(async () => {
    const collection = mongoose.connection.collection('accounts');
    const filter = { accountNumber: /^2-[1-4]\d{4}$/ };
    if (siteArg) filter.site = new mongoose.Types.ObjectId(siteArg.split('=')[1]);
    const accounts = await collection.find(filter, { projection: { accountNumber: 1, name: 1, site: 1 } }).toArray();
    const changes = accounts
      .map((a) => ({
        _id: a._id,
        site: a.site,
        name: a.name,
        from: a.accountNumber,
        to: renumberLiabilityAccount(a.accountNumber),
      }))
      .filter((c) => c.from !== c.to);

    changes.slice(0, 20).forEach((c) => console.log(`${c.from} -> ${c.to}  ${c.name}`));
    if (changes.length > 20) console.log(`... and ${changes.length - 20} more`);

    if (apply && changes.length > 0) {
      // phase 1: park on a temporary number, phase 2: final number (a rotation would clash on the unique index)
      await collection.bulkWrite(
        changes.map((c) => ({ updateOne: { filter: { _id: c._id }, update: { $set: { accountNumber: `TMP-${c._id}` } } } }))
      );
      await collection.bulkWrite(
        changes.map((c) => ({ updateOne: { filter: { _id: c._id }, update: { $set: { accountNumber: c.to } } } }))
      );
    }
    console.log(
      apply
        ? `Applied: ${changes.length} account(s) renumbered.`
        : `Dry run: ${changes.length} account(s) would be renumbered. Use --apply.`
    );
    process.exit(0);
  })
  .catch((err) => {
    console.error('Account number migration failed:', err);
    process.exit(1);
  });
