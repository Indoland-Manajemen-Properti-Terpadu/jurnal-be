/* eslint-disable no-console */
/**
 * Finds issued sales invoices that have an item worth money but no sales journal (`items[].journalTransaction` empty).
 * Before the fix in `createSale`, a journal that failed to post was only logged and the invoice was saved anyway, so
 * the receivable and the revenue were never booked, while payments and returns of that invoice were still posted.
 *
 *   npm run audit:sale-journals                       prints the report, changes nothing
 *   npm run audit:sale-journals -- --site=<siteId>    only one site
 *
 * Report only, there is no --apply: the right correction depends on the invoice (its date may sit in a locked period,
 * a payment or a return may already be posted, the revenue account of that day may differ from today's mapping), so an
 * accountant posts it by hand. For each invoice the report gives the missing entry: Dr receivable / Cr revenue for
 * the amount of the item, dated like the invoice.
 */
const mongoose = require('mongoose');
const config = require('../src/config/config');
const { Sale } = require('../src/modules/sale/sale.model');
const { JournalTransaction } = require('../src/modules/journal/journal.model');
const { SALE_STATUS } = require('../src/modules/sale/sale.constant');
const { JOURNAL_SOURCE } = require('../src/modules/journal/journal.source');

const args = process.argv.slice(2);
const siteArg = args.find((arg) => arg.startsWith('--site='));
const siteFilter = siteArg ? { site: new mongoose.Types.ObjectId(siteArg.split('=')[1]) } : {};

// same test as `postSaleJournals`: an item worth nothing makes no journal
const isWorth = (item) => (item.amount || 0) + (item.taxAmount || 0) > 0;

const run = async () => {
  const candidates = await Sale.find({
    ...siteFilter,
    deleted: false,
    status: { $nin: [SALE_STATUS.DRAFT, SALE_STATUS.VOID] },
    'items.journalTransaction': null,
  })
    .setOptions({ autopopulate: false })
    .select('site transactionNumber status transactionDate paidAmount items createdAt')
    .sort({ site: 1, transactionDate: 1 })
    .lean();
  const sales = candidates.filter((sale) => sale.items.some((item) => !item.journalTransaction && isWorth(item)));

  // journals the invoice does have besides its own: payments and returns posted against the missing receivable
  const related = await JournalTransaction.aggregate([
    {
      $match: {
        deleted: false,
        status: { $ne: 'VOID' },
        sourceId: { $in: sales.map((s) => s._id) },
        sourceType: { $in: [JOURNAL_SOURCE.SALE_PAYMENT, JOURNAL_SOURCE.SALE_RETURN, JOURNAL_SOURCE.SALE_ADJUSTMENT] },
      },
    },
    { $group: { _id: { sale: '$sourceId', type: '$sourceType' }, count: { $sum: 1 } } },
  ]);
  const relatedOf = (saleId) =>
    related.filter((r) => String(r._id.sale) === String(saleId)).reduce((all, r) => ({ ...all, [r._id.type]: r.count }), {});

  const report = sales.map((sale) => {
    const missing = sale.items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => !item.journalTransaction && isWorth(item));
    return {
      site: String(sale.site),
      invoice: sale.transactionNumber,
      id: String(sale._id),
      status: sale.status,
      date: sale.transactionDate && sale.transactionDate.toISOString().slice(0, 10),
      createdAt: sale.createdAt && sale.createdAt.toISOString(),
      paidAmount: sale.paidAmount || 0,
      otherJournals: relatedOf(sale._id),
      missingItems: missing.map(({ item, index }) => ({
        line: index + 1,
        amount: item.amount || 0,
        tax: item.taxAmount || 0,
      })),
      missingEntry: `Dr receivable / Cr revenue ${missing.reduce(
        (sum, { item }) => sum + (item.amount || 0) + (item.taxAmount || 0),
        0
      )}`,
    };
  });

  console.log(JSON.stringify(report, null, 2));
  console.log(
    report.length === 0
      ? 'No issued invoice without a sales journal.'
      : `${report.length} issued invoice(s) without a sales journal. Post the missing entry of each by hand.`
  );
};

mongoose
  .connect(config.mongoose.url, config.mongoose.options)
  .then(run)
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Sale journal audit failed:', err);
    process.exit(1);
  });
