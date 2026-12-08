/* eslint-disable no-console, no-restricted-syntax, no-await-in-loop */
/**
 * Backfill active PO/SPK with retired statuses, and correct BILLED statuses based on verified quantities.
 * Run without arguments for a preview. --apply writes the new status. --site=<siteId> limits the run.
 */
const mongoose = require('mongoose');

const { PO_STATUS } = require('../src/modules/purchaseOrder/purchaseOrder.constant');

const STATUSES_TO_CHECK = ['DRAFT', 'SENT', PO_STATUS.BILLED];

const migratePurchaseOrderStatuses = async ({ PurchaseOrder, orderStatusContextOf, apply, site, onChange }) => {
  const filter = { status: { $in: STATUSES_TO_CHECK } };
  if (site) filter.site = site;
  const candidates = PurchaseOrder.find(filter).setOptions({ autopopulate: false }).select('_id').lean().cursor();
  const session = apply ? await mongoose.startSession() : null;
  let count = 0;
  try {
    for await (const candidate of candidates) {
      const migrateOrder = async () => {
        const order = await PurchaseOrder.findOne({ ...filter, _id: candidate._id })
          .setOptions({ autopopulate: false })
          .session(session);
        if (!order) return null;

        const { status } = await orderStatusContextOf(order, order.site, session);
        if (status === order.status) return null;
        if (session) {
          const result = await PurchaseOrder.collection.updateOne(
            { _id: order._id, site: order.site, status: order.status, deleted: false },
            { $set: { status } },
            { session }
          );
          if (result.matchedCount !== 1) throw new Error(`PO/SPK berubah ketika dimigrasi: ${order.transactionNumber}`);
        }

        return { site: String(order.site), order: order.transactionNumber, from: order.status, to: status };
      };
      const change = session ? await session.withTransaction(migrateOrder) : await migrateOrder();
      if (change) {
        onChange(change);
        count += 1;
      }
    }
  } finally {
    await candidates.close();
    if (session) await session.endSession();
  }
  return count;
};

const main = async (args) => {
  const sites = args.filter((arg) => /^--site=[a-f\d]{24}$/i.test(arg));
  if (sites.length > 1 || args.some((arg) => arg !== '--apply' && !sites.includes(arg))) {
    throw new Error('Usage: node scripts/migrate-purchase-order-status.js [--apply] [--site=<siteId>]');
  }
  const apply = args.includes('--apply');
  const site = sites.length ? new mongoose.Types.ObjectId(sites[0].split('=')[1]) : null;
  process.env.SKIP_MIGRATION_ON_IMPORT = '1';
  /* eslint-disable global-require */
  const config = require('../src/config/config');
  const { PurchaseOrder } = require('../src/modules/purchaseOrder/purchaseOrder.model');
  const { orderStatusContextOf } = require('../src/modules/purchaseOrder/purchaseOrder.service');
  /* eslint-enable global-require */

  await mongoose.connect(config.mongoose.url, { ...config.mongoose.options, autoCreate: false, autoIndex: false });
  try {
    console.log(JSON.stringify({ database: mongoose.connection.name, site, mode: apply ? 'apply' : 'dry-run' }));
    const count = await migratePurchaseOrderStatuses({
      PurchaseOrder,
      orderStatusContextOf,
      apply,
      site,
      onChange: (change) => console.log(JSON.stringify(change)),
    });
    console.log(apply ? `Updated ${count} PO/SPK.` : `Would update ${count} PO/SPK. Use --apply to write changes.`);
  } finally {
    await mongoose.disconnect();
  }
};

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error('Purchase order status migration failed:', error);
    process.exitCode = 1;
  });
}

module.exports = { migratePurchaseOrderStatuses };
