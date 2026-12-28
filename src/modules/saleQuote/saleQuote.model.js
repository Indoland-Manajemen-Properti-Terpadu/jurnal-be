const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { DISCOUNT_TYPE } = require('../sale/sale.constant');
const { QUOTE_STATUS } = require('./saleQuote.constant');

const quoteItemSchema = mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', autopopulate: true, default: null },
  description: { type: String, trim: true, default: '' },
  quantity: { type: Number, required: true, min: 0.01 },
  unitPrice: { type: Number, required: true, min: 0 },
  tax: { type: mongoose.Schema.Types.ObjectId, ref: 'Tax', autopopulate: true, default: null },
  taxes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tax', autopopulate: true }],
  taxBreakdown: [
    { _id: false, tax: mongoose.Schema.Types.ObjectId, name: String, rate: Number, effect: String, amount: Number },
  ],
  taxAmount: { type: Number, default: 0 },
  withholdingAmount: { type: Number, default: 0 },
  // base amount before the document discount and without tax
  amount: { type: Number, required: true, min: 0 },
  // share of the document discount
  discountAmount: { type: Number, default: 0 },
});

const saleQuoteSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    validUntil: { type: Date, required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true, autopopulate: true },
    paymentTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentTerm', autopopulate: true, default: null },
    tags: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tag', autopopulate: true }],
    // "Unit / Tower" on the form: free text
    unitTower: { type: String, trim: true, default: '' },
    customerRefNumber: { type: String, trim: true, default: '' },
    isPriceIncludeTax: { type: Boolean, default: false },
    items: { type: [quoteItemSchema], default: [] },
    subtotal: { type: Number, default: 0 },
    discountType: { type: String, enum: [...Object.values(DISCOUNT_TYPE), null], default: null },
    discountValue: { type: Number, default: 0, min: 0 },
    discountAmount: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    withholdingAmount: { type: Number, default: 0 },
    finalAmount: { type: Number, default: 0 },
    taxBreakdown: [
      { _id: false, tax: mongoose.Schema.Types.ObjectId, name: String, rate: Number, effect: String, amount: Number },
    ],
    total: { type: Number, default: 0 },
    status: { type: String, enum: Object.values(QUOTE_STATUS), default: QUOTE_STATUS.DRAFT },
    terms: { type: String, trim: true, default: '' },
    memo: { type: String, trim: true, default: '' },
    attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
    // the order made from this quote while it is active (cleared when that order is cancelled or deleted)
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'SaleOrder', autopopulate: false, default: null },
    // who the quote was emailed to and the note sent with it (kept so "Kirim Ulang Email" starts from them)
    emails: [{ type: String, trim: true }],
    message: { type: String, trim: true, default: '' },
    sentAt: { type: Date },
    // last time the quote was emailed (send or resend), for the pause between resends
    lastEmailedAt: { type: Date },
    acceptedAt: { type: Date },
    rejectedAt: { type: Date },
    rejectReason: { type: String, trim: true },
    voidReason: { type: String, trim: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
  },
  { timestamps: true }
);

saleQuoteSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
saleQuoteSchema.index({ site: 1, status: 1, transactionDate: -1 });
saleQuoteSchema.index({ site: 1, transactionDate: -1 });
saleQuoteSchema.index({ site: 1, customer: 1 });

saleQuoteSchema.plugin(toJSON);
saleQuoteSchema.plugin(paginate);
saleQuoteSchema.plugin(autoPopulate);
saleQuoteSchema.plugin(mongooseDelete, { deletedAt: true });

saleQuoteSchema.pre('find', function () {
  this.where({ deleted: false });
});
saleQuoteSchema.pre('findOne', function () {
  this.where({ deleted: false });
});
saleQuoteSchema.pre('countDocuments', function () {
  this.where({ deleted: false });
});

const SaleQuote = mongoose.model('SaleQuote', saleQuoteSchema);

module.exports = { SaleQuote, saleQuoteSchema };
