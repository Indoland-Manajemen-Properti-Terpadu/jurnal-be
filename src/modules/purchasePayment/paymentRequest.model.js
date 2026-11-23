const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { approvalFields } = require('../approval/approval.fields');
const { PAYMENT_REQUEST_STATUS, PAYMENT_REQUEST_KIND } = require('./paymentRequest.constant');
const { approvalNotifyPlugin } = require('../notification/approvalNotify.plugin');

const userRef = { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false };

const requestItemSchema = mongoose.Schema(
  {
    bill: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseBill', required: true, autopopulate: false },
    amount: { type: Number, required: true, min: 0.01 },
  },
  { _id: false }
);

/** Payment request: a down payment of an order or the settlement of bills, approved before it is paid. */
const paymentRequestSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    kind: { type: String, enum: Object.values(PAYMENT_REQUEST_KIND), required: true },
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true, autopopulate: true },
    // a down payment: the order it is for
    purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', autopopulate: false, default: null },
    // a settlement: the bills it pays (one vendor)
    items: { type: [requestItemSchema], default: [] },
    amount: { type: Number, required: true, min: 0.01 },
    // when the vendor expects the money (the earliest due date of the bills, or the date asked)
    dueDate: { type: Date },
    // a down payment: the asset account it is posted to when paid, and how much of it bills have used
    advanceAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
    advanceAppliedAmount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: Object.values(PAYMENT_REQUEST_STATUS), default: PAYMENT_REQUEST_STATUS.DRAFT },
    paymentVoucher: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchasePayment', autopopulate: false, default: null },
    approvedAt: { type: Date },
    paidAt: { type: Date },
    memo: { type: String, trim: true, default: '' },
    attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
    cancelReason: { type: String, trim: true },
    createdBy: userRef,
    updatedBy: userRef,
    ...approvalFields,
  },
  { timestamps: true }
);

paymentRequestSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
paymentRequestSchema.index({ site: 1, status: 1, transactionDate: -1 });
paymentRequestSchema.index({ site: 1, vendor: 1 });
paymentRequestSchema.index({ site: 1, purchaseOrder: 1 });
paymentRequestSchema.index({ site: 1, 'items.bill': 1 });

paymentRequestSchema.plugin(toJSON);
paymentRequestSchema.plugin(paginate);
paymentRequestSchema.plugin(autoPopulate);
paymentRequestSchema.plugin(mongooseDelete, { deletedAt: true });

paymentRequestSchema.pre('find', function () {
  this.where({ deleted: false });
});
paymentRequestSchema.pre('findOne', function () {
  this.where({ deleted: false });
});
paymentRequestSchema.pre('countDocuments', function () {
  this.where({ deleted: false });
});

paymentRequestSchema.plugin(approvalNotifyPlugin, {
  label: 'Permintaan pembayaran',
  numberField: 'transactionNumber',
  link: (d) => `/purchase/payment-requests/${d.id}`,
});
const PurchasePaymentRequest = mongoose.model('PurchasePaymentRequest', paymentRequestSchema);

module.exports = { PurchasePaymentRequest, paymentRequestSchema };
