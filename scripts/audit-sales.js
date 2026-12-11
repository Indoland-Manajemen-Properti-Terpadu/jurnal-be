/* eslint-disable no-console */
/**
 * Data check of sales invoices after the QA fixes on invoice number, void and tax accounts.
 *
 *   npm run audit:sales                       dry run: prints the report, changes nothing
 *   npm run audit:sales -- --apply            sets the remaining amount of void invoices to 0
 *   npm run audit:sales -- --site=<siteId>    only one site
 *
 * Only the remaining amount of void invoices is changed (--apply). Duplicate invoice numbers and taxes posting to a
 * forbidden account are reported for an admin to fix by hand (rename the invoice / change the tax account), because
 * the right fix depends on the invoice.
 */
const mongoose = require('mongoose');
const config = require('../src/config/config');
const { Sale } = require('../src/modules/sale/sale.model');
const { Tax } = require('../src/modules/tax/tax.model');
const { SALE_STATUS } = require('../src/modules/sale/sale.constant');
const { findForbiddenTaxAccounts } = require('../src/modules/tax/tax.rules');

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const siteArg = args.find((arg) => arg.startsWith('--site='));
const siteFilter = siteArg ? { site: new mongoose.Types.ObjectId(siteArg.split('=')[1]) } : {};

const run = async () => {
  const voidFilter = { ...siteFilter, deleted: false, status: SALE_STATUS.VOID, remainingAmount: { $ne: 0 } };
  const voidCount = await Sale.countDocuments(voidFilter);
  if (apply && voidCount > 0) {
    await Sale.updateMany(voidFilter, { $set: { remainingAmount: 0 } });
  }

  const duplicates = await Sale.aggregate([
    { $match: { ...siteFilter, deleted: false } },
    {
      $group: {
        _id: { site: '$site', transactionNumber: '$transactionNumber' },
        count: { $sum: 1 },
        sales: { $push: { id: '$_id', status: '$status', externalId: '$externalId', createdAt: '$createdAt' } },
      },
    },
    { $match: { count: { $gt: 1 } } },
    { $sort: { '_id.site': 1, '_id.transactionNumber': 1 } },
  ]);

  const taxes = await Tax.find({ ...siteFilter, salesAccount: { $ne: null } })
    .setOptions({ autopopulate: false })
    .select('site name salesAccount')
    .populate({
      path: 'salesAccount',
      select: 'name accountNumber category',
      options: { autopopulate: false },
      populate: { path: 'category', select: 'categoryID', options: { autopopulate: false } },
    })
    .lean();
  const badTaxes = taxes
    .filter((tax) => tax.salesAccount && findForbiddenTaxAccounts([tax.salesAccount]).length > 0)
    .map((tax) => ({
      site: tax.site,
      tax: tax.name,
      salesAccount: `${tax.salesAccount.accountNumber} - ${tax.salesAccount.name}`,
    }));

  console.log(
    JSON.stringify(
      {
        voidInvoicesWithRemainingAmount: voidCount,
        duplicateInvoiceNumbers: duplicates.map((d) => ({ ...d._id, count: d.count, sales: d.sales })),
        taxesWithForbiddenSalesAccount: badTaxes,
      },
      null,
      2
    )
  );
  console.log(
    apply
      ? `Applied: remaining amount of ${voidCount} void invoice(s) set to 0.`
      : `Dry run: ${voidCount} void invoice(s) would get remaining amount 0. Use --apply.`
  );
};

mongoose
  .connect(config.mongoose.url, config.mongoose.options)
  .then(run)
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Sales audit failed:', err);
    process.exit(1);
  });
