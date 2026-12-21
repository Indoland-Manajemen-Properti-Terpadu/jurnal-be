/* eslint-disable no-await-in-loop, no-restricted-syntax, security/detect-non-literal-fs-filename */
process.env.SKIP_MIGRATION_ON_IMPORT = 'true';
const fs = require('fs');
const mongoose = require('mongoose');
const config = require('../src/config/config');
const logger = require('../src/config/logger');
const { Sale } = require('../src/modules/sale/sale.model');
const { Product } = require('../src/modules/product/product.model');
const { SalePayment } = require('../src/modules/salePayment/salePayment.model');
const { PendingChange } = require('../src/modules/pendingChange/pendingChange.model');
const { GeneralSetting } = require('../src/modules/setting/setting.model');
const { reconcile } = require('../src/modules/sale/saleFine.cutover');

const main = async () => {
  const args = process.argv.slice(2);
  const manifestPath = args.find((arg) => !arg.startsWith('--'));
  if (!manifestPath)
    throw new Error('Usage: node scripts/enable-monthly-fine-on-payment.js manifest.json [--apply --receipt=receipt.json]');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!mongoose.isValidObjectId(manifest.site) || !Array.isArray(manifest.invoices) || !manifest.invoices.length) {
    throw new Error('Manifest must contain a site and its monthly invoices');
  }
  const receiptPath = args.find((arg) => arg.startsWith('--receipt='))?.slice('--receipt='.length);
  if (args.includes('--apply') && !receiptPath) throw new Error('--receipt is required with --apply');
  await mongoose.connect(config.mongoose.url, config.mongoose.options);
  const site = new mongoose.Types.ObjectId(manifest.site);
  const setting = await GeneralSetting.findOne({ site }).lean();
  const precision = setting?.decimalPrecision ?? 2;
  const cutovers = mongoose.connection.db.collection('monthly_fine_cutovers');
  const previous = await cutovers.findOne({ site });
  if (previous) {
    if (JSON.stringify(previous.receipt.manifest) !== JSON.stringify(manifest)) {
      throw new Error('Site already has a different cutover manifest');
    }
    if (receiptPath) fs.writeFileSync(receiptPath, `${JSON.stringify(previous.receipt, null, 2)}\n`, { flag: 'wx' });
    await mongoose.disconnect();
    return;
  }
  if (args.includes('--apply')) {
    await SalePayment.createIndexes();
    await PendingChange.createIndexes();
  }
  const session = await mongoose.startSession();
  const receipt = { manifest, activatedAt: new Date().toISOString(), baselines: {} };
  try {
    await session.withTransaction(async () => {
      const ids = manifest.invoices.map((entry) => entry.externalId);
      const sales = await Sale.collection.find({ site, externalId: { $in: ids }, deleted: false }, { session }).toArray();
      if (sales.length !== ids.length) throw new Error('Missing or duplicate external invoices');
      const pending = await PendingChange.collection.findOne(
        {
          site,
          deleted: false,
          status: 'PENDING',
          type: { $in: ['SALE_PAYMENT', 'SALE_PAYMENT_ALLOCATION', 'SALE_ADJUSTMENT'] },
          $or: [
            { referenceId: { $in: sales.map((sale) => sale._id) } },
            { 'payload.sales': { $in: ids } },
            { 'payload.allocations.sale': { $in: ids } },
          ],
        },
        { session }
      );
      if (pending) throw new Error(`Resolve pending payment/adjustment ${pending._id} before cutover`);
      const products = await Product.collection.find({ site }, { session }).toArray();
      const productCodes = Object.fromEntries(products.map((product) => [String(product._id), product.external_code]));
      for (const row of manifest.invoices) {
        const sale = sales.find((entry) => entry.externalId === row.externalId);
        if (['VOID', 'DRAFT'].includes(sale.status)) throw new Error(`Invoice ${row.externalId} is not issued`);
        if (sale.lateFeeRecognitionMode === 'ON_PAYMENT') {
          throw new Error(`Invoice ${row.externalId} is already activated; reuse the original cutover receipt`);
        }
        receipt.baselines[row.externalId] = reconcile(row, sale, productCodes, precision);
        if (args.includes('--apply')) {
          await Sale.updateOne(
            { _id: sale._id, site },
            {
              $set: {
                lateFeeRecognitionMode: 'ON_PAYMENT',
                lateFeeRecognitionActivatedAt: receipt.activatedAt,
                lateFeeLegacyBaseline: {
                  amount: sale.lateFeeAmount || 0,
                  paid: sale.lateFeePaidAmount || 0,
                  source: receipt.baselines[row.externalId],
                },
              },
            },
            { session }
          );
        }
      }
      if (args.includes('--apply')) {
        await cutovers.insertOne({ site, receipt }, { session });
        await PendingChange.collection.updateMany(
          { site, type: 'FINE', status: 'PENDING', referenceId: { $in: sales.map((sale) => sale._id) }, deleted: false },
          {
            $set: {
              deleted: true,
              deletedAt: new Date(),
              'payload.supersededReason': 'Monthly fines recognized on payment',
              'payload.supersededAt': receipt.activatedAt,
            },
          },
          { session }
        );
      }
    });
    if (args.includes('--apply')) {
      fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, { flag: 'wx' });
    }
    logger.info(
      `${args.includes('--apply') ? 'Activated' : 'Preflight passed'}: ${manifest.invoices.length} monthly invoices`
    );
  } finally {
    await session.endSession();
    await mongoose.disconnect();
  }
};

main().catch((error) => {
  logger.error(error.message);
  process.exitCode = 1;
});
