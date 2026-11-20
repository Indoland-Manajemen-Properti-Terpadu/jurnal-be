const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { approvalFields } = require('../approval/approval.fields');
const { AMOUNT_TYPE } = require('../purchase/purchase.calc');
const { PO_STATUS } = require('./purchaseOrder.constant');

const orderItemSchema = mongoose.Schema({
  // the PR item this line came from
  requestItem: { type: mongoose.Schema.Types.ObjectId, default: null },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', autopopulate: true, default: null },
  description: { type: String, trim: true, default: '' },
  quantity: { type: Number, required: true, min: 0.01 },
  unit: { type: mongoose.Schema.Types.ObjectId, ref: 'Unit', autopopulate: true, default: null },
  unitPrice: { type: Number, required: true, min: 0 },
  tax: { type: mongoose.Schema.Types.ObjectId, ref: 'Tax', autopopulate: true, default: null },
  // false: the tax cannot be credited (vendor without tax invoice or not a taxable entrepreneur), so it is part of the cost
  // share of the document discount (the tax is worked out after it)
  discountAmount: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  // base amount (without tax)
  amount: { type: Number, required: true, min: 0 },
  receivedQty: { type: Number, default: 0, min: 0 },
  billedQty: { type: Number, default: 0, min: 0 },
  // unbilled payable posted by receipts (value of the received quantity) and cleared by verified bills
  accruedAmount: { type: Number, default: 0, min: 0 },
  accrualClearedAmount: { type: Number, default: 0, min: 0 },
  // quantity of verified bills, which have cleared the accrual
  clearedQty: { type: Number, default: 0, min: 0 },
});

const purchaseOrderSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    expectedDate: { type: Date },
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true, autopopulate: true },
    purchaseRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseRequest', required: true, autopopulate: false },
    // warehouse the stocked goods of this PO are meant for: the receipt defaults to it, and the warehouse cannot be switched off while the PO waits
    warehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', autopopulate: false, default: null },
    paymentTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentTerm', autopopulate: true, default: null },
    deliveryAddress: { type: String, trim: true, default: '' },
    isPriceIncludeTax: { type: Boolean, default: false },
    items: { type: [orderItemSchema], default: [] },
    subtotal: { type: Number, default: 0 },
    discountType: { type: String, enum: [...Object.values(AMOUNT_TYPE), null], default: null },
    discountValue: { type: Number, default: 0, min: 0 },
    discountAmount: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    withholdingType: { type: String, enum: [...Object.values(AMOUNT_TYPE), null], default: null },
    withholdingValue: { type: Number, default: 0, min: 0 },
    withholdingAmount: { type: Number, default: 0 },
    // account the PPh is credited to (default: the `purchase_withholding_payable` mapping) and its code, e.g. PPh23
    withholdingAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
    withholdingTaxCode: { type: String, trim: true, default: '' },
    // total - withholding: what the vendor is finally owed
    finalAmount: { type: Number, default: 0 },
    status: { type: String, enum: Object.values(PO_STATUS), default: PO_STATUS.DRAFT },
    memo: { type: String, trim: true, default: '' },
    attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
    voidReason: { type: String, trim: true },
    closedAt: { type: Date },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    ...approvalFields,
  },
  { timestamps: true }
);

purchaseOrderSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
purchaseOrderSchema.index({ site: 1, status: 1, transactionDate: -1 });
purchaseOrderSchema.index({ site: 1, vendor: 1 });

purchaseOrderSchema.plugin(toJSON);
purchaseOrderSchema.plugin(paginate);
purchaseOrderSchema.plugin(autoPopulate);
purchaseOrderSchema.plugin(mongooseDelete, { deletedAt: true });

purchaseOrderSchema.pre('find', function () {
  this.where({ deleted: false });
});
purchaseOrderSchema.pre('findOne', function () {
  this.where({ deleted: false });
});
purchaseOrderSchema.pre('countDocuments', function () {
  this.where({ deleted: false });
});

const PurchaseOrder = mongoose.model('PurchaseOrder', purchaseOrderSchema);

module.exports = { PurchaseOrder, purchaseOrderSchema };
