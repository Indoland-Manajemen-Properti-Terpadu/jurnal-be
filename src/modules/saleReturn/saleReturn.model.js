const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { approvalFields } = require('../approval/approval.fields');
const { RETURN_STATUS, SETTLEMENT } = require('./saleReturn.constant');

const returnItemSchema = mongoose.Schema({
  // the invoice line that is returned
  saleItem: { type: mongoose.Schema.Types.ObjectId, required: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', autopopulate: true, default: null },
  description: { type: String, trim: true, default: '' },
  quantity: { type: Number, required: true, min: 0.01 },
  // the returned part of the invoice line: amount before discount, its discount, tax and withholding (PPh)
  amount: { type: Number, default: 0 },
  discountAmount: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  withholdingAmount: { type: Number, default: 0 },
  taxBreakdown: [
    { _id: false, tax: mongoose.Schema.Types.ObjectId, name: String, rate: Number, effect: String, amount: Number },
  ],
});

const saleReturnSchema = mongoose.Schema(
  {
    ...approvalFields,
    submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    decisionHistory: [
      {
        _id: false,
        type: { type: String },
        at: Date,
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
        note: String,
      },
    ],
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true, autopopulate: true },
    // the invoice this return corrects, and its number as it was when the return was made (for lists)
    sale: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', required: true, autopopulate: false },
    saleNumber: { type: String, trim: true, default: '' },
    reason: { type: String, trim: true, required: true },
    settlement: { type: String, enum: Object.values(SETTLEMENT), default: SETTLEMENT.REDUCE_INVOICE },
    memo: { type: String, trim: true, default: '' },
    items: { type: [returnItemSchema], default: [] },
    // worked out from the invoice when the return is made and again when it is posted
    amount: { type: Number, default: 0 },
    discountAmount: { type: Number, default: 0 },
    net: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    withholdingAmount: { type: Number, default: 0 },
    taxBreakdown: [
      { _id: false, tax: mongoose.Schema.Types.ObjectId, name: String, rate: Number, effect: String, amount: Number },
    ],
    // the receivable the return reverses (credit note amount)
    finalAmount: { type: Number, default: 0 },
    // part taken off the invoice itself; the rest is credit with the customer
    appliedToInvoice: { type: Number, default: 0, min: 0 },
    creditUsed: { type: Number, default: 0, min: 0 },
    creditRemaining: { type: Number, default: 0, min: 0 },
    refundHeld: { type: Number, default: 0, min: 0 },
    refundRequests: [
      {
        request: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'PurchasePaymentRequest',
          required: true,
          autopopulate: false,
        },
        requestNumber: String,
        voucher: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchasePayment', autopopulate: false },
        voucherNumber: String,
        amount: { type: Number, required: true, min: 0.01 },
        status: { type: String, required: true },
        requestedAt: Date,
        requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
        paidAt: Date,
        paidBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
      },
    ],
    status: { type: String, enum: Object.values(RETURN_STATUS), default: RETURN_STATUS.DRAFT },
    journalTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransaction',
      autopopulate: false,
      default: null,
    },
    postedAt: { type: Date },
    postedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    /** cash paid back for the credit left after posting (makes the return Selesai) */
    refundJournal: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransaction',
      autopopulate: false,
      default: null,
    },
    /** credit used on other invoices of the customer; the journal moves it from customer credit to receivable */
    applications: [
      {
        sale: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', required: true },
        saleNumber: { type: String },
        amount: { type: Number, required: true, min: 0 },
        appliedAt: { type: Date, required: true },
        memo: { type: String, trim: true, default: '' },
        appliedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        journalTransaction: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalTransaction', default: null },
        items: [{ saleItem: { type: mongoose.Schema.Types.ObjectId }, amount: { type: Number } }],
        voided: { type: Boolean, default: false },
        // who undid the use of credit, and when (older uses have neither)
        voidedAt: { type: Date },
        voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      },
    ],
    refundAmount: { type: Number, default: 0, min: 0 },
    refundAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false },
    refundDate: { type: Date },
    refundMemo: { type: String, trim: true },
    refundedAt: { type: Date },
    refundedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    voidReason: { type: String, trim: true },
    voidedAt: { type: Date },
    voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
  },
  { timestamps: true }
);

saleReturnSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
saleReturnSchema.index({ site: 1, sale: 1, status: 1 });
saleReturnSchema.index({ site: 1, customer: 1, status: 1 });
saleReturnSchema.index({ site: 1, status: 1, transactionDate: -1 });
saleReturnSchema.index({ site: 1, transactionDate: -1 });

saleReturnSchema.plugin(toJSON);
saleReturnSchema.plugin(paginate);
saleReturnSchema.plugin(autoPopulate);
saleReturnSchema.plugin(mongooseDelete, { deletedAt: true });

saleReturnSchema.pre('find', function () {
  this.where({ deleted: false });
});
saleReturnSchema.pre('findOne', function () {
  this.where({ deleted: false });
});
saleReturnSchema.pre('countDocuments', function () {
  this.where({ deleted: false });
});

const SaleReturn = mongoose.model('SaleReturn', saleReturnSchema);

module.exports = { SaleReturn, saleReturnSchema };
