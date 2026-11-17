/* eslint-disable no-console */
/**
 * Give stored reversal lines the line type (transactionType) of the line they reverse.
 *
 * Reversals posted before journal.reversal.js always got DEFAULT. The reversal of a closing journal (reopened
 * period) was then counted by the trial balance and profit & loss while the voided closing journal was not, so
 * revenue/expense grew by one more period on every reopen and retained earnings got a debit balance.
 * Only the line type changes: amounts, account balances and running balances stay as they are.
 *
 *   npm run fix:reversal-line-types                      dry run: prints the lines to change, changes nothing
 *   npm run fix:reversal-line-types -- --apply           applies the change
 *   npm run fix:reversal-line-types -- --site=<siteId>   only one site
 */
const mongoose = require('mongoose');
const config = require('../src/config/config');
const { JournalTransaction } = require('../src/modules/journal/journal.model');
const { JournalTransactionDetail } = require('../src/modules/journal/journalDetail.model');
const { reversalTypeFixes } = require('../src/modules/journal/journal.reversal');

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const siteArg = args.find((arg) => arg.startsWith('--site='));

const loadDetails = (ids) =>
  JournalTransactionDetail.find({ _id: { $in: ids } })
    .setOptions({ autopopulate: false })
    .select('account debit credit transactionType')
    .lean();

const run = async () => {
  const filter = { status: 'REVERSAL', reverses: { $ne: null } };
  if (siteArg) [, filter.site] = siteArg.split('=');
  const reversals = await JournalTransaction.find(filter)
    .setOptions({ autopopulate: false })
    .select('site transactionNumber reverses transactionDetail')
    .lean();

  const report = [];
  // sequential: a few hundred reversals at most, and it keeps the load on the database low
  // eslint-disable-next-line no-restricted-syntax
  for (const reversal of reversals) {
    // eslint-disable-next-line no-await-in-loop
    const original = await JournalTransaction.findOne({ _id: reversal.reverses })
      .setOptions({ autopopulate: false })
      .select('transactionNumber transactionDetail')
      .lean();
    if (!original) {
      console.warn(`Reversal #${reversal.transactionNumber}: original journal not found, skipped`);
      // eslint-disable-next-line no-continue
      continue;
    }
    // eslint-disable-next-line no-await-in-loop
    const [originalDetails, reversalDetails] = await Promise.all([
      loadDetails(original.transactionDetail),
      loadDetails(reversal.transactionDetail),
    ]);
    const fixes = reversalTypeFixes(originalDetails, reversalDetails);
    if (fixes.length > 0) {
      report.push({
        site: String(reversal.site),
        reversal: reversal.transactionNumber,
        original: original.transactionNumber,
        lines: fixes,
      });
    }
  }

  const lines = report.flatMap((r) => r.lines);
  if (apply && lines.length > 0) {
    const byType = lines.reduce((acc, line) => ({ ...acc, [line.to]: [...(acc[line.to] || []), line.id] }), {});
    await Promise.all(
      Object.entries(byType).map(([type, ids]) =>
        JournalTransactionDetail.updateMany({ _id: { $in: ids } }, { $set: { transactionType: type } })
      )
    );
  }

  console.log(JSON.stringify(report, null, 2));
  console.log(
    apply
      ? `Applied: ${lines.length} line(s) in ${report.length} reversal journal(s) updated.`
      : `Dry run: ${lines.length} line(s) in ${report.length} reversal journal(s) would change. Use --apply.`
  );
};

mongoose
  .connect(config.mongoose.url, config.mongoose.options)
  .then(run)
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Fixing reversal line types failed:', err);
    process.exit(1);
  });
