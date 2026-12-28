const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { DISCOUNT_TYPE } = require('../sale/sale.constant');
const { ORDER_STATUS } = require('./saleOrder.constant');

const orderItemSchema = mongoose.Schema({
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
  // quantity billed by invoices that are not void; `remainingQty` is worked out when read (saleOrder.logic.js)
  invoicedQty: { type: Number, default: 0, min: 0 },
});

const saleOrderSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    // "Target selesai"
    targetDate: { type: Date, default: null },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true, autopopulate: true },
    // the quote this order was made from, if any
    quote: { type: mongoose.Schema.Types.ObjectId, ref: 'SaleQuote', autopopulate: false, default: null },
    paymentTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentTerm', autopopulate: true, default: null },
    tags: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tag', autopopulate: true }],
    // "Unit / Tower" on the form: free text
    unitTower: { type: String, trim: true, default: '' },
    customerRefNumber: { type: String, trim: true, default: '' },
    // "Alamat / Catatan Pengiriman"
    deliveryAddress: { type: String, trim: true, default: '' },
    isPriceIncludeTax: { type: Boolean, default: false },
    items: { type: [orderItemSchema], default: [] },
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
    status: { type: String, enum: Object.values(ORDER_STATUS), default: ORDER_STATUS.DRAFT },
    terms: { type: String, trim: true, default: '' },
    // "Pesan di Pesanan": printed on the order
    message: { type: String, trim: true, default: '' },
    memo: { type: String, trim: true, default: '' },
    // the latest invoice made from this order
    sale: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', autopopulate: false, default: null },
    // every invoice that still bills this order and what each took from the lines; a void invoice gives it back
    invoices: {
      type: [
        {
          _id: false,
          sale: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', autopopulate: false, required: true },
          items: [{ _id: false, item: mongoose.Schema.Types.ObjectId, quantity: Number }],
        },
      ],
      default: [],
    },
    // who the order was emailed to (kept so "Kirim Ulang Email" starts from them)
    emails: [{ type: String, trim: true }],
    sentAt: { type: Date },
    // last time the order was emailed (send or resend), for the pause between resends
    lastEmailedAt: { type: Date },
    confirmedAt: { type: Date },
    cancelledAt: { type: Date },
    cancelReason: { type: String, trim: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
  },
  { timestamps: true }
);

saleOrderSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
saleOrderSchema.index({ site: 1, status: 1, transactionDate: -1 });
saleOrderSchema.index({ site: 1, transactionDate: -1 });
saleOrderSchema.index({ site: 1, customer: 1 });

saleOrderSchema.plugin(toJSON);
saleOrderSchema.plugin(paginate);
saleOrderSchema.plugin(autoPopulate);
saleOrderSchema.plugin(mongooseDelete, { deletedAt: true });

saleOrderSchema.pre('find', function () {
  this.where({ deleted: false });
});
saleOrderSchema.pre('findOne', function () {
  this.where({ deleted: false });
});
saleOrderSchema.pre('countDocuments', function () {
  this.where({ deleted: false });
});

const SaleOrder = mongoose.model('SaleOrder', saleOrderSchema);

module.exports = { SaleOrder, saleOrderSchema };
