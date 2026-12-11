/* eslint-disable no-console */
/**
 * Orders invoiced before invoicing in parts existed: COMPLETED, one invoice in `sale`, no `invoices` record and no
 * `invoicedQty` on the lines. Mark every line as fully invoiced and record that invoice, so voiding it gives the
 * quantity back like any other invoice.
 *
 *   npm run migrate:sale-order-invoiced             dry run: prints what would change, writes nothing
 *   npm run migrate:sale-order-invoiced -- --apply  applies it
 *
 * Safe to run again: only touches orders without an `invoices` record. Back up the database before --apply.
 */
const mongoose = require('mongoose');
const config = require('../src/config/config');
const { SaleOrder } = require('../src/modules/saleOrder/saleOrder.model');

const apply = process.argv.slice(2).includes('--apply');

mongoose
  .connect(config.mongoose.url, config.mongoose.options)
  .then(async () => {
    const orders = await SaleOrder.collection
      .find({ status: 'COMPLETED', sale: { $ne: null }, 'invoices.0': { $exists: false } })
      .toArray();
    console.log(`${orders.length} COMPLETED order(s) without an invoice record`);
    // eslint-disable-next-line no-restricted-syntax
    for (const order of orders) {
      const items = order.items.map((item) => ({ item: item._id, quantity: item.quantity }));
      console.log(`  ${order.transactionNumber}: ${items.length} line(s), invoice ${order.sale}`);
      if (apply) {
        // eslint-disable-next-line no-await-in-loop
        await SaleOrder.collection.updateOne(
          { _id: order._id },
          {
            $set: {
              items: order.items.map((item) => ({ ...item, invoicedQty: item.quantity })),
              invoices: [{ sale: order.sale, items }],
            },
          }
        );
      }
    }
    console.log(apply ? `Applied: ${orders.length} order(s) updated.` : 'Dry run: nothing written. Use --apply.');
    process.exit(0);
  })
  .catch((err) => {
    console.error('Sale order migration failed:', err);
    process.exit(1);
  });
