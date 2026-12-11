const mongoose = require('mongoose');
const { toJSON, paginate } = require('../../models/plugins');
const { MOVEMENT_TYPE } = require('./stock.constant');

/**
 * Stock ledger. Append only: a cancelled document adds a `REVERSAL` movement, nothing is edited or deleted.
 * `quantity` and `value` are signed (positive in, negative out).
 */
const stockMovementSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, autopopulate: false },
    warehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true, autopopulate: false },
    movementDate: { type: Date, required: true },
    type: { type: String, enum: Object.values(MOVEMENT_TYPE), required: true },
    quantity: { type: Number, required: true },
    unitCost: { type: Number, default: 0 },
    value: { type: Number, required: true },
    // balance after this movement, for the stock card
    runningQty: { type: Number, required: true },
    runningValue: { type: Number, required: true },
    avgCost: { type: Number, default: 0 },
    // stock opname: why the count differed, and the account of the difference (locked when the opname was posted)
    adjustmentReason: { type: String },
    adjustmentAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false },
    // what the unit cost of an incoming movement is made of (whole quantity): price (dpp), freight and VAT that is part of the cost
    costBreakdown: {
      dpp: { type: Number, default: 0 },
      freight: { type: Number, default: 0 },
      vat: { type: Number, default: 0 },
    },
    // the document that caused it; `sourceItemId` is the line of that document
    sourceType: { type: String, required: true, trim: true },
    sourceId: { type: mongoose.Schema.Types.ObjectId, required: true },
    sourceItemId: { type: mongoose.Schema.Types.ObjectId },
    journalTransaction: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalTransaction', autopopulate: false },
    isReversal: { type: Boolean, default: false },
    // set on a REVERSAL: the movement it undoes (a movement is undone once)
    reversalOf: { type: mongoose.Schema.Types.ObjectId, ref: 'StockMovement', autopopulate: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
  },
  { timestamps: true }
);

stockMovementSchema.index({ site: 1, product: 1, warehouse: 1, movementDate: 1, createdAt: 1 });
// "is this warehouse used" and the stock of a warehouse read by warehouse first
stockMovementSchema.index({ site: 1, warehouse: 1 });
stockMovementSchema.index({ site: 1, sourceType: 1, sourceId: 1 });
// a document line moves the stock of a warehouse once (makes posting idempotent)
stockMovementSchema.index(
  { site: 1, sourceType: 1, sourceId: 1, sourceItemId: 1, warehouse: 1, type: 1 },
  { unique: true, partialFilterExpression: { isReversal: false } }
);
stockMovementSchema.index(
  { reversalOf: 1 },
  { unique: true, partialFilterExpression: { reversalOf: { $type: 'objectId' } } }
);

stockMovementSchema.plugin(toJSON);
stockMovementSchema.plugin(paginate);

const StockMovement = mongoose.model('StockMovement', stockMovementSchema);

module.exports = { StockMovement, stockMovementSchema };
