const mongoose = require('mongoose');
const { toJSON, paginate } = require('../../models/plugins');
const { OPNAME_STATUS } = require('./stock.constant');
const { REASON } = require('./opname.rules');

const lineSchema = mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, autopopulate: false },
  // book quantity frozen when the count starts (O3); 0 for a product found on the shelf
  bookQty: { type: Number, default: 0 },
  // null = not counted yet; 0 = counted and not there (O7)
  countedQty: { type: Number, default: null, min: 0 },
  // combined average cost on the count date (O6); the accountant fills it when the product has none yet
  unitCost: { type: Number, default: 0, min: 0 },
  // true when `unitCost` is the average cost of the books; false means the accountant has to give the price
  costFromBooks: { type: Boolean, default: false },
  reason: { type: String, enum: [...Object.values(REASON), null], default: null },
  note: { type: String, trim: true, default: '' },
  isFound: { type: Boolean, default: false },
  needsRecount: { type: Boolean, default: false },
  countedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
  countedAt: { type: Date },
});

const historySchema = mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    action: { type: String, required: true },
    note: { type: String, default: '' },
  },
  { _id: false }
);

/**
 * Stok opname: the physical count of one warehouse on one date, compared with the books. Posting adds
 * `OPNAME_GAIN` / `OPNAME_LOSS` movements to the stock ledger and a journal each; the opname holds no stock itself.
 */
const stockOpnameSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    number: { type: String, required: true, trim: true },
    warehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true, autopopulate: false },
    // count date (cut-off)
    date: { type: Date, required: true },
    scope: {
      type: { type: String, enum: ['all', 'category', 'manual'], default: 'all' },
      categoryIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ProductCategory' }],
      productIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
    },
    counterUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false, default: null },
    notes: { type: String, trim: true, default: '' },
    status: { type: String, enum: Object.values(OPNAME_STATUS), default: OPNAME_STATUS.DRAFT },
    lines: { type: [lineSchema], default: [] },
    history: { type: [historySchema], default: [] },
    startedAt: { type: Date },
    postedAt: { type: Date },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    cancelledAt: { type: Date },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
  },
  { timestamps: true }
);

stockOpnameSchema.index({ site: 1, number: 1 }, { unique: true });
stockOpnameSchema.index({ site: 1, warehouse: 1, status: 1 });
// one running opname per warehouse (O1), also against two requests at once
stockOpnameSchema.index(
  { site: 1, warehouse: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['counting', 'pending_approval'] } } }
);

stockOpnameSchema.plugin(toJSON);
stockOpnameSchema.plugin(paginate);

const StockOpname = mongoose.model('StockOpname', stockOpnameSchema);

module.exports = { StockOpname, stockOpnameSchema };
