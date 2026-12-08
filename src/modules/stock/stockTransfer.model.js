const mongoose = require('mongoose');
const { toJSON, paginate, mongooseDelete } = require('../../models/plugins');
const { TRANSFER_STATUS } = require('./stock.constant');
const { approvalFields } = require('../approval/approval.fields');
const { approvalNotifyPlugin } = require('../notification/approvalNotify.plugin');

const transferItemSchema = mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, autopopulate: false },
  quantity: { type: Number, required: true, min: 0 },
  // cost taken out of the source warehouse (the average cost at that moment); the same value goes into the target
  unitCost: { type: Number, default: 0 },
  value: { type: Number, default: 0 },
});

/**
 * Pindah barang: stock moved from one warehouse to another. It is a request until approved (Settings > Alur
 * Persetujuan) and moves no stock before that. The value does not change, so there is no journal. A mistake in a
 * posted transfer is undone by voiding (reversal movements), never by editing.
 */
const stockTransferSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    fromWarehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true, autopopulate: false },
    toWarehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true, autopopulate: false },
    items: { type: [transferItemSchema], default: [] },
    memo: { type: String, trim: true, default: '' },
    status: { type: String, enum: Object.values(TRANSFER_STATUS), default: TRANSFER_STATUS.PENDING_APPROVAL },
    // when the stock moved (the approval day), which can be later than `transactionDate`, the day of the request
    postedAt: { type: Date },
    ...approvalFields,
    voidReason: { type: String, trim: true },
    voidedAt: { type: Date },
    voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
  },
  { timestamps: true }
);

stockTransferSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
stockTransferSchema.index({ site: 1, transactionDate: -1 });
stockTransferSchema.index({ site: 1, fromWarehouse: 1 });
stockTransferSchema.index({ site: 1, toWarehouse: 1 });

stockTransferSchema.plugin(toJSON);
stockTransferSchema.plugin(paginate);
stockTransferSchema.plugin(mongooseDelete, { deletedAt: true });

stockTransferSchema.plugin(approvalNotifyPlugin, {
  label: 'Pindah barang',
  numberField: 'transactionNumber',
  link: (d) => `/stock/transfers/${d.id}`,
});
const StockTransfer = mongoose.model('StockTransfer', stockTransferSchema);

module.exports = { StockTransfer, stockTransferSchema };
