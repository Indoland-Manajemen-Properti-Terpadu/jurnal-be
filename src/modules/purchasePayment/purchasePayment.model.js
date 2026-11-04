const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { approvalFields } = require('../purchase/purchaseApproval.fields');
const { PAYMENT_STATUS, PAYMENT_TYPE } = require('./purchasePayment.constant');

const paymentItemSchema = mongoose.Schema(
  {
    bill: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseBill', required: true, autopopulate: false },
    amount: { type: Number, required: true, min: 0.01 },
  },
  { _id: false }
);

const purchasePaymentSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true, autopopulate: true },
    type: { type: String, enum: Object.values(PAYMENT_TYPE), default: PAYMENT_TYPE.BILL },
    // the PO an advance is for (optional)
    purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', autopopulate: false, default: null },
    // an advance: the asset account it is posted to when paid, and how much of it bills have used
    advanceAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
    advanceAppliedAmount: { type: Number, default: 0, min: 0 },
    // every bill of a voucher belongs to the vendor (an advance has none)
    items: { type: [paymentItemSchema], default: [] },
    totalAmount: { type: Number, default: 0, min: 0 },
    paymentMethod: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentMethod', autopopulate: true, default: null },
    // cash or bank account the money leaves; the payment method's or the default deposit account when empty
    depositAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
    // fee charged by the payment method, known when the voucher is paid
    adminFee: { type: Number, default: 0, min: 0 },
    referenceNumber: { type: String, trim: true, default: '' },
    status: { type: String, enum: Object.values(PAYMENT_STATUS), default: PAYMENT_STATUS.DRAFT },
    journalTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransaction',
      autopopulate: false,
      default: null,
    },
    paidAt: { type: Date },
    paidBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    tags: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tag', autopopulate: false }],
    memo: { type: String, trim: true, default: '' },
    attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
    voidReason: { type: String, trim: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    ...approvalFields,
  },
  { timestamps: true }
);

purchasePaymentSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
purchasePaymentSchema.index({ site: 1, status: 1, transactionDate: -1 });
purchasePaymentSchema.index({ site: 1, vendor: 1 });
purchasePaymentSchema.index({ site: 1, 'items.bill': 1 });

purchasePaymentSchema.plugin(toJSON);
purchasePaymentSchema.plugin(paginate);
purchasePaymentSchema.plugin(autoPopulate);
purchasePaymentSchema.plugin(mongooseDelete, { deletedAt: true });

purchasePaymentSchema.pre('find', function () {
  this.where({ deleted: false });
});
purchasePaymentSchema.pre('findOne', function () {
  this.where({ deleted: false });
});
purchasePaymentSchema.pre('countDocuments', function () {
  this.where({ deleted: false });
});

const PurchasePayment = mongoose.model('PurchasePayment', purchasePaymentSchema);

module.exports = { PurchasePayment, purchasePaymentSchema };
