const mongoose = require('mongoose');
const { toJSON, paginate } = require('../../models/plugins');

/**
 * Current stock of a product in a warehouse. A cache of the `StockMovement` ledger, changed only by `stock.service`
 * inside the transaction of the document that moves the stock. Never deleted.
 */
const stockBalanceSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, autopopulate: false },
    warehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true, autopopulate: false },
    quantity: { type: Number, default: 0, min: 0 },
    value: { type: Number, default: 0, min: 0 },
    avgCost: { type: Number, default: 0, min: 0 },
    // date of the latest movement, to refuse backdated ones
    lastMovementDate: { type: Date, default: null },
  },
  { timestamps: true }
);

stockBalanceSchema.index({ site: 1, product: 1, warehouse: 1 }, { unique: true });
stockBalanceSchema.index({ site: 1, warehouse: 1 });

stockBalanceSchema.plugin(toJSON);
stockBalanceSchema.plugin(paginate);

const StockBalance = mongoose.model('StockBalance', stockBalanceSchema);

module.exports = { StockBalance, stockBalanceSchema };
