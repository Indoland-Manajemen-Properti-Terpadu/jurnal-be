/* eslint-disable no-console */
/**
 * Add faktur-DP lines to untouched legacy PO/SPK after the invoice-first DP rollout.
 * Always dry-run first. Apply only explicit order numbers on one site.
 *
 * node scripts/backfill-purchase-dp-invoices.js --order=SPK/2026/11/0018 --order=SPK/2026/11/0019
 * node scripts/backfill-purchase-dp-invoices.js --site=<siteId> --order=... --apply
 */
const mongoose = require('mongoose');
const config = require('../src/config/config');
const { PurchaseOrder } = require('../src/modules/purchaseOrder/purchaseOrder.model');
const { PurchaseBill } = require('../src/modules/purchaseBill/purchaseBill.model');
const { GoodsReceipt } = require('../src/modules/goodsReceipt/goodsReceipt.model');
const { PurchasePaymentRequest } = require('../src/modules/purchasePayment/paymentRequest.model');
const { PurchaseOrderPriceChange } = require('../src/modules/purchaseOrder/purchaseOrderPriceChange.model');
const { Tax } = require('../src/modules/tax/tax.model');
const { splitLegacyAdvanceLines } = require('../src/modules/purchaseOrder/purchaseOrder.advanceMigration');
const { advanceAmountOfPriced } = require('../src/modules/paymentTerm/paymentTerm.schedule');
const { calculatePurchaseTotals } = require('../src/modules/purchase/purchase.calc');
const { uniqueIds, applyTaxRates } = require('../src/modules/purchase/purchase.references');
const settingService = require('../src/modules/setting/setting.service');

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const siteArg = args.find((arg) => arg.startsWith('--site='));
const site = siteArg && siteArg.slice('--site='.length);
const numbers = args.filter((arg) => arg.startsWith('--order=')).map((arg) => arg.slice('--order='.length));

if (numbers.length === 0 || (apply && !site)) {
  console.error('Sebutkan --order=<nomor> (dan --site=<id> untuk --apply).');
  process.exit(1);
}
if (site && !mongoose.isValidObjectId(site)) {
  console.error('--site harus ID site 24 karakter dari hasil dry-run, bukan teks contoh.');
  process.exit(1);
}

const checkUntouched = async (order, session) => {
  if (!['WAITING_ADVANCE', 'WAITING_RECEIPT', 'WAITING_BILL'].includes(order.status)) {
    throw new Error('Status PO/SPK tidak aman untuk migrasi otomatis');
  }
  if (
    order.items.some(
      (item) =>
        item.receivedQty ||
        item.pendingQty ||
        item.billedQty ||
        item.clearedQty ||
        item.accruedAmount ||
        item.accrualClearedAmount
    )
  ) {
    throw new Error('PO/SPK sudah memiliki progres baris');
  }
  const scope = { site: order.site, purchaseOrder: order._id };
  const [bill, receipt, request, priceChange] = await Promise.all([
    PurchaseBill.exists({ site: order.site, purchaseOrders: order._id, status: { $ne: 'VOID' } })
      .setOptions({ autopopulate: false })
      .session(session || null),
    GoodsReceipt.exists({ ...scope, status: { $ne: 'VOID' } })
      .setOptions({ autopopulate: false })
      .session(session || null),
    PurchasePaymentRequest.exists({ ...scope, status: { $nin: ['CANCELLED', 'REJECTED'] } })
      .setOptions({ autopopulate: false })
      .session(session || null),
    PurchaseOrderPriceChange.exists({ ...scope, status: 'PENDING_APPROVAL' })
      .setOptions({ autopopulate: false })
      .session(session || null),
  ]);
  if (bill || receipt || request || priceChange) {
    throw new Error('PO/SPK sudah memiliki faktur, penerimaan, payment request, atau perubahan harga tertunda');
  }
};

const prepare = async (order, session) => {
  await checkUntouched(order, session);
  const precision = await settingService.getDecimalPrecision(order.site);
  const lines = splitLegacyAdvanceLines(
    {
      advanceAmount: order.advanceAmount,
      termSnapshot: order.termSnapshot,
      items: order.items.map((item) => item.toObject()),
    },
    precision
  );
  const taxIds = uniqueIds(lines.map((item) => item.tax));
  const taxes = taxIds.length
    ? await Tax.find({ _id: { $in: taxIds }, site: order.site })
        .setOptions({ autopopulate: false })
        .lean()
    : [];
  if (taxes.length !== taxIds.length) throw new Error('Referensi pajak PO/SPK tidak ditemukan pada site');
  const { items: calculatedItems, ...totalsOfPriced } = calculatePurchaseTotals(
    {
      items: applyTaxRates(lines, taxes),
      isPriceIncludeTax: order.isPriceIncludeTax,
      discountType: order.discountType,
      discountValue: order.discountValue,
      freightAmount: order.freightAmount,
      withholdingType: order.withholdingType,
      withholdingValue: order.withholdingValue,
    },
    precision
  );
  const priced = {
    items: calculatedItems.map(({ taxRate, ...item }) => item),
    ...totalsOfPriced,
  };
  const totals = ['subtotal', 'discountAmount', 'freightAmount', 'taxAmount', 'total', 'withholdingAmount', 'finalAmount'];
  const changed = totals.filter((field) => Math.abs((priced[field] || 0) - (order[field] || 0)) > 10 ** -precision / 2);
  if (changed.length) throw new Error(`Total bergeser pada ${changed.join(', ')}; perlu rekonsiliasi manual`);
  return { priced, advanceAmount: advanceAmountOfPriced(priced, order.termSnapshot, precision) };
};

const run = async () => {
  await mongoose.connect(config.mongoose.url, config.mongoose.options);
  try {
    // eslint-disable-next-line no-restricted-syntax
    for (const number of [...new Set(numbers)]) {
      // eslint-disable-next-line no-await-in-loop
      const order = await PurchaseOrder.findOne({ transactionNumber: number, ...(site ? { site } : {}) }).setOptions({
        autopopulate: false,
      });
      if (!order) throw new Error(`${number}: PO/SPK tidak ditemukan`);
      // eslint-disable-next-line no-await-in-loop
      const plan = await prepare(order);
      const report = {
        number,
        site: String(order.site),
        before: { items: order.items.length, total: order.total, advanceAmount: order.advanceAmount },
        after: { items: plan.priced.items.length, total: plan.priced.total, advanceAmount: plan.advanceAmount },
      };
      if (apply) {
        // eslint-disable-next-line no-await-in-loop
        const session = await mongoose.startSession();
        try {
          // eslint-disable-next-line no-await-in-loop
          await session.withTransaction(async () => {
            const fresh = await PurchaseOrder.findOne({ _id: order._id, site })
              .setOptions({ autopopulate: false })
              .session(session);
            if (!fresh || fresh.updatedAt.getTime() !== order.updatedAt.getTime()) {
              throw new Error(`${number}: PO/SPK berubah setelah dry-run`);
            }
            await checkUntouched(fresh, session);
            fresh.items = plan.priced.items;
            fresh.advanceAmount = plan.advanceAmount;
            fresh.termSnapshot.advanceOutsideInstallments = true;
            await fresh.validate();
            // save() triggers mongoose-autopopulate's post-save hook, which needs the whole app's model registry.
            // This script writes only these checked fields and keeps the optimistic updatedAt guard.
            const result = await PurchaseOrder.updateOne(
              { _id: fresh._id, site, updatedAt: fresh.updatedAt },
              {
                $set: {
                  items: fresh.items.map((item) => item.toObject()),
                  advanceAmount: fresh.advanceAmount,
                  'termSnapshot.advanceOutsideInstallments': true,
                },
              },
              { session, runValidators: true }
            );
            if (result.matchedCount !== 1) throw new Error(`${number}: PO/SPK berubah saat migrasi`);
          });
        } finally {
          // eslint-disable-next-line no-await-in-loop
          await session.endSession();
        }
      }
      console.log(JSON.stringify({ ...report, applied: apply }));
    }
  } finally {
    await mongoose.disconnect();
  }
};

run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
