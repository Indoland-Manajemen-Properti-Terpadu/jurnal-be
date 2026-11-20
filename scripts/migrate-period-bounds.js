/* eslint-disable no-console */
/**
 * Accounting periods saved before dates were normalized end at the start of their last day, so that day was not locked
 * (see normalizePeriodDates in accountingPeriod.rules.js). Move every period to start at 00:00 of its first day and end
 * at 23:59:59.999 of its last day (Jakarta). The calendar days do not change, only the hours.
 *
 *   npm run migrate:period-bounds             dry run: prints what would change, writes nothing
 *   npm run migrate:period-bounds -- --apply  applies it
 *
 * Safe to run again (a normalized period maps to itself). Back up the database before --apply.
 */
const mongoose = require('mongoose');
const config = require('../src/config/config');
const { AccountingPeriod } = require('../src/modules/accountingPeriod/accountingPeriod.model');
const { normalizePeriodDates } = require('../src/modules/accountingPeriod/accountingPeriod.rules');

const apply = process.argv.slice(2).includes('--apply');

mongoose
  .connect(config.mongoose.url, config.mongoose.options)
  .then(async () => {
    const periods = await AccountingPeriod.collection.find({}).toArray();
    let changed = 0;
    // eslint-disable-next-line no-restricted-syntax
    for (const period of periods) {
      const next = normalizePeriodDates(period);
      if (next.startDate.getTime() === period.startDate.getTime() && next.endDate.getTime() === period.endDate.getTime()) {
        // eslint-disable-next-line no-continue
        continue;
      }
      changed += 1;
      console.log(
        `  ${period.name} (${period.type}${period.deleted ? ', deleted' : ''}): ` +
          `${period.startDate.toISOString()} - ${period.endDate.toISOString()} -> ` +
          `${next.startDate.toISOString()} - ${next.endDate.toISOString()}`
      );
      if (apply) {
        // eslint-disable-next-line no-await-in-loop
        await AccountingPeriod.collection.updateOne({ _id: period._id }, { $set: next });
      }
    }
    console.log(`${periods.length} period(s), ${changed} to change`);
    console.log(apply ? `Applied: ${changed} period(s) updated.` : 'Dry run: nothing written. Use --apply.');
    process.exit(0);
  })
  .catch((err) => {
    console.error('Period migration failed:', err);
    process.exit(1);
  });
