const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { PAYMENT_STATUS } = require('./purchasePayment.constant');
const { PAYMENT_REQUEST_KIND } = require('./paymentRequest.constant');
const { approvalFields } = require('../approval/approval.fields');
const { approvalNotifyPlugin } = require('../notification/approvalNotify.plugin');

const userRef = { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false };

/** What a voucher pays, from its payment requests: a down payment, or an amount of one bill. */
const paymentItemSchema = mongoose.Schema(
  {
    paymentRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PurchasePaymentRequest',
      required: true,
      autopopulate: false,
    },
    kind: { type: String, enum: Object.values(PAYMENT_REQUEST_KIND), required: true },
    bill: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseBill', autopopulate: false, default: null },
    purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', autopopulate: false, default: null },
    saleReturn: { type: mongoose.Schema.Types.ObjectId, ref: 'SaleReturn', autopopulate: false, default: null },
    amount: { type: Number, required: true, min: 0.01 },
  },
  { _id: false }
);

/** Payment voucher: pays approved payment requests of one vendor. */
const purchasePaymentSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    paymentSchedule: { type: Date, default: null },
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true, autopopulate: true },
    paymentRequests: [{ type: mongoose.Schema.Types.ObjectId, ref: 'PurchasePaymentRequest', autopopulate: false }],
    items: { type: [paymentItemSchema], default: [] },
    totalAmount: { type: Number, default: 0, min: 0 },
    paymentMethod: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentMethod', autopopulate: true, default: null },
    // cash or bank account the money leaves; the payment method's or the default deposit account when empty
    depositAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
    recipientBank: {
      bankName: { type: String, trim: true },
      accountNumber: { type: String, trim: true },
      accountHolder: { type: String, trim: true },
    },
    // Bank fee entered when the voucher is paid; separate from the vendor amount.
    adminFee: { type: Number, default: 0, min: 0 },
    // transfer reference of the payment
    referenceNumber: { type: String, trim: true, default: '' },
    status: { type: String, enum: Object.values(PAYMENT_STATUS), default: PAYMENT_STATUS.DRAFT },
    // Existing DRAFT vouchers were issued before PV approval existed; new vouchers must pass the configured flow.
    approvalRequired: { type: Boolean, default: false },
    journalTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransaction',
      autopopulate: false,
      default: null,
    },
    paidAt: { type: Date },
    paidBy: userRef,
    tags: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tag', autopopulate: false }],
    memo: { type: String, trim: true, default: '' },
    // proof of payment (transfer slip)
    attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
    voidReason: { type: String, trim: true },
    issuedAt: { type: Date },
    issuedBy: userRef,
    createdBy: userRef,
    updatedBy: userRef,
    ...approvalFields,
  },
  { timestamps: true }
);

purchasePaymentSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
purchasePaymentSchema.index({ site: 1, status: 1, transactionDate: -1 });
purchasePaymentSchema.index({ site: 1, vendor: 1 });
purchasePaymentSchema.index({ site: 1, 'items.bill': 1 });
purchasePaymentSchema.index({ site: 1, paymentRequests: 1 });
// The aging report checks what changed since it was calculated.
purchasePaymentSchema.index({ site: 1, updatedAt: 1 });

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

purchasePaymentSchema.plugin(approvalNotifyPlugin, {
  label: 'Payment voucher',
  numberField: 'transactionNumber',
  link: (d) => `/purchase/payments/${d.id}`,
});

const PurchasePayment = mongoose.model('PurchasePayment', purchasePaymentSchema);

module.exports = { PurchasePayment, purchasePaymentSchema };
