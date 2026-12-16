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
    // the vendor of the bill: a request may hold bills of several vendors, each paid by its own voucher
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', autopopulate: false, default: null },
    // the voucher that pays this line (empty until it is issued)
    voucher: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchasePayment', autopopulate: false, default: null },
  },
  { _id: false }
);

/** Payment request: a down payment of an order or the settlement of bills, approved before it is paid. */
const paymentRequestSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    transactionNumber: { type: String, required: true, trim: true },
    requestKey: { type: String, trim: true },
    transactionDate: { type: Date, required: true },
    kind: { type: String, enum: Object.values(PAYMENT_REQUEST_KIND), required: true },
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true, autopopulate: true },
    // every vendor of the request (a settlement may pay several; `vendor` is the first)
    vendors: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Contact', autopopulate: false }],
    // a down payment: the order it is for
    purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', autopopulate: false, default: null },
    saleReturn: { type: mongoose.Schema.Types.ObjectId, ref: 'SaleReturn', autopopulate: false, default: null },
    recipientBank: {
      bankName: { type: String, trim: true },
      accountNumber: { type: String, trim: true },
      accountHolder: { type: String, trim: true },
    },
    // a settlement: the bills it pays, of one or more vendors
    items: { type: [requestItemSchema], default: [] },
    amount: { type: Number, required: true, min: 0.01 },
    // when the vendor expects the money (the earliest due date of the bills, or the date asked)
    dueDate: { type: Date },
    // Planned transfer date and the ledger cash/bank account chosen by the requester.
    paymentSchedule: { type: Date, default: null },
    depositAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
    // Ledger balance when the PR was submitted, for an auditable PDF summary.
    fundingBalanceAtSubmit: { type: Number, default: null },
    fundingTransfers: [
      {
        journal: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalTransaction', autopopulate: false },
        amount: { type: Number, min: 0 },
        sourceAccountNumber: { type: String },
        sourceAccountName: { type: String },
        sourceBalanceAtSubmit: { type: Number },
      },
    ],
    // a down payment: the asset account it is posted to when paid, and how much of it bills have used
    advanceAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
    advanceAppliedAmount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: Object.values(PAYMENT_REQUEST_STATUS), default: PAYMENT_REQUEST_STATUS.DRAFT },
    // the voucher of a down payment, or the first voucher of a settlement; `paymentVouchers` has all of them (one per vendor)
    paymentVoucher: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchasePayment', autopopulate: false, default: null },
    paymentVouchers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'PurchasePayment', autopopulate: false }],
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
paymentRequestSchema.index({ site: 1, vendors: 1 });
paymentRequestSchema.index({ site: 1, purchaseOrder: 1 });
paymentRequestSchema.index({ site: 1, saleReturn: 1, createdAt: -1 });
paymentRequestSchema.index({ site: 1, requestKey: 1 }, { unique: true, partialFilterExpression: { requestKey: { $type: 'string' } } });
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
