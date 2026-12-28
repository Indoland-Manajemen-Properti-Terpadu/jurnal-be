const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { approvalFields } = require('../approval/approval.fields');
const { GR_STATUS, GR_KIND } = require('./goodsReceipt.constant');
const { approvalNotifyPlugin } = require('../notification/approvalNotify.plugin');

const receiptItemSchema = mongoose.Schema({
  // the PO item that was received
  purchaseOrderItem: { type: mongoose.Schema.Types.ObjectId, required: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', autopopulate: true, default: null },
  description: { type: String, trim: true, default: '' },
  unit: { type: mongoose.Schema.Types.ObjectId, ref: 'Unit', autopopulate: true, default: null },
  // accepted quantity
  receivedQty: { type: Number, required: true, min: 0 },
  // refused quantity (damaged, wrong spec): recorded, not accrued and not billed
  rejectedQty: { type: Number, default: 0, min: 0 },
  priceRevision: { type: Number, default: 0 },
  // value accrued for this line (unbilled payable)
  accrualAmount: { type: Number, default: 0, min: 0 },
  // Server costing snapshot; absent on legacy receipts whose inventory was accrued before discount.
  capitalizeDiscount: Boolean,
  // part of the accrual that is freight (ongkir), for the tooltip "DPP + ongkir"
  freightAmount: { type: Number, default: 0, min: 0 },
  // share of the paid down payment (faktur DP) moved from Uang Muka Pembelian to the cost of this line
  advanceAmount: { type: Number, default: 0, min: 0 },
  // quantity already on bills
  billedQty: { type: Number, default: 0, min: 0 },
});

/** Goods receipt (FPB) or service acceptance (BAPP) of a sent purchase order. */
const goodsReceiptSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    kind: { type: String, enum: Object.values(GR_KIND), default: GR_KIND.GOODS },
    purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', required: true, autopopulate: false },
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true, autopopulate: true },
    // vendor's delivery note (surat jalan) number
    deliveryNote: { type: String, trim: true, default: '' },
    // where the goods were received (default: the order's warehouse); stocked products move into it (`stock.receive`)
    warehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', autopopulate: true, default: null },
    items: { type: [receiptItemSchema], default: [] },
    // value of the accepted lines (the amount of a BAPP approval)
    amount: { type: Number, default: 0 },
    status: { type: String, enum: Object.values(GR_STATUS), default: GR_STATUS.POSTED },
    // journal that accrues the received value; none when the received value is 0
    journalTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransaction',
      autopopulate: false,
      default: null,
    },
    postedAt: { type: Date },
    freightOrdinal: Number,
    freightAllowance: Number,
    memo: { type: String, trim: true, default: '' },
    attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
    voidReason: { type: String, trim: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    ...approvalFields,
  },
  { timestamps: true }
);

goodsReceiptSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
goodsReceiptSchema.index({ site: 1, purchaseOrder: 1 });
goodsReceiptSchema.index({ site: 1, vendor: 1, status: 1 });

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

goodsReceiptSchema.plugin(approvalNotifyPlugin, {
  label: 'Penerimaan barang',
  numberField: 'transactionNumber',
  link: (d) => `/purchase/receipts/${d.id}`,
});
const GoodsReceipt = mongoose.model('GoodsReceipt', goodsReceiptSchema);

module.exports = { GoodsReceipt, goodsReceiptSchema };
