const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { GR_STATUS } = require('./goodsReceipt.constant');

const receiptItemSchema = mongoose.Schema({
  // the PO item that was received
  purchaseOrderItem: { type: mongoose.Schema.Types.ObjectId, required: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', autopopulate: true, default: null },
  description: { type: String, trim: true, default: '' },
  unit: { type: mongoose.Schema.Types.ObjectId, ref: 'Unit', autopopulate: true, default: null },
  receivedQty: { type: Number, required: true, min: 0.01 },
  // value accrued for this line (unbilled payable)
  accrualAmount: { type: Number, default: 0, min: 0 },
});

const goodsReceiptSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', required: true, autopopulate: false },
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true, autopopulate: true },
    // vendor's delivery note (surat jalan) number
    // warehouse the stocked products of this receipt went into; null when it has none
    warehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', autopopulate: false, default: null },
    deliveryNote: { type: String, trim: true, default: '' },
    items: { type: [receiptItemSchema], default: [] },
    status: { type: String, enum: Object.values(GR_STATUS), default: GR_STATUS.POSTED },
    // journal that accrues the received value; none when the received value is 0
    journalTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransaction',
      autopopulate: false,
      default: null,
    },
    memo: { type: String, trim: true, default: '' },
    attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
    voidReason: { type: String, trim: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
  },
  { timestamps: true }
);

goodsReceiptSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
goodsReceiptSchema.index({ site: 1, purchaseOrder: 1 });

goodsReceiptSchema.plugin(toJSON);
goodsReceiptSchema.plugin(paginate);
goodsReceiptSchema.plugin(autoPopulate);
goodsReceiptSchema.plugin(mongooseDelete, { deletedAt: true });

goodsReceiptSchema.pre('find', function () {
  this.where({ deleted: false });
});
goodsReceiptSchema.pre('findOne', function () {
  this.where({ deleted: false });
});
goodsReceiptSchema.pre('countDocuments', function () {
  this.where({ deleted: false });
});

const GoodsReceipt = mongoose.model('GoodsReceipt', goodsReceiptSchema);

module.exports = { GoodsReceipt, goodsReceiptSchema };
