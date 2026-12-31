/* eslint-disable no-param-reassign */
const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { SALE_STATUS, DISCOUNT_TYPE } = require('./sale.constant');
const { getDisplayStatus, getSaleActions, getSaleFlags } = require('./sale.status');

const saleItemSchema = mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      autopopulate: true,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    quantity: {
      type: Number,
      required: true,
      min: 0.01,
    },
    unitPrice: {
      type: Number,
      required: true,
      min: 0,
    },
    tax: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tax',
      autopopulate: true,
      default: null,
    },
    taxes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tax', autopopulate: true }],
    taxBreakdown: [
      {
        _id: false,
        tax: { type: mongoose.Schema.Types.ObjectId, ref: 'Tax' },
        name: String,
        rate: Number,
        effect: { type: String, enum: ['add', 'deduct'] },
        amount: Number,
      },
    ],
    taxAmount: {
      type: Number,
      default: 0,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    // share of the sale's discount and withholding that falls on this item (amount stays before discount)
    discountAmount: {
      type: Number,
      default: 0,
    },
    withholdingAmount: {
      type: Number,
      default: 0,
    },
    salesAccount: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      default: null,
    },
    accountReceivable: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      default: null,
    },
    journalTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransaction',
      default: null,
      autopopulate: true,
    },
    paidAmount: {
      type: Number,
      default: 0,
    },
    // quantity already returned by posted sale returns (a return may not exceed `quantity - returnedQty`)
    returnedQty: {
      type: Number,
      default: 0,
      min: 0,
    },
    adjustedAmount: {
      type: Number,
      required: true,
      default: 0,
    },
  },
  {
    _id: true,
  }
);

const saleSchema = mongoose.Schema(
  {
    externalId: {
      type: String,
      trim: true,
      default: null,
      index: true,
    },
    // Stable hash of an imported invoice number, unique per site even across different uploaded files.
    importKey: { type: String, default: null },
    // The sale order this invoice was made from (the order is COMPLETED while this invoice is not void)
    saleOrder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SaleOrder',
      default: null,
    },
    // Created through the external-app API token (proapps); only that channel may delete or void it
    createdByApi: {
      type: Boolean,
      default: false,
    },
    // Imported invoices dated on/before the published opening-balance conversion date.
    // Their receivable already exists in opening balances, so issue no sales journal.
    isLegacy: { type: Boolean, default: false },
    site: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Site',
      required: true,
      autopopulate: false,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Contact',
      required: true,
      autopopulate: true,
    },
    emails: [
      {
        type: String,
        trim: true,
      },
    ],
    // Set only after the invoice email provider confirms a successful send.
    emailSentAt: {
      type: Date,
      default: null,
    },
    billingAddress: {
      type: String,
      trim: true,
      default: '',
    },
    unitTower: { type: String, trim: true, default: '' },
    taxInvoiceSerial: { type: String, trim: true, default: '' },
    otherTaxBase: { type: Boolean, default: false },
    transactionDate: {
      type: Date,
      required: true,
    },
    transactionNumber: {
      type: String,
      required: true,
      trim: true,
    },
    tags: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tag',
        autopopulate: true,
      },
    ],
    customerRefNumber: {
      type: String,
      trim: true,
      default: '',
    },
    paymentTerm: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PaymentTerm',
      autopopulate: true,
      default: null,
    },
    dueDate: {
      type: Date,
      required: true,
    },
    isPriceIncludeTax: {
      type: Boolean,
      default: false,
    },
    items: [saleItemSchema],
    subtotal: {
      type: Number,
      required: true,
      default: 0,
    },
    discountType: {
      type: String,
      enum: [DISCOUNT_TYPE.PERCENTAGE, DISCOUNT_TYPE.NOMINAL],
      default: null,
    },
    discountValue: {
      type: Number,
      default: 0,
    },
    discountAmount: {
      type: Number,
      default: 0,
    },
    taxAmount: {
      type: Number,
      default: 0,
    },
    taxBreakdown: [
      {
        _id: false,
        tax: { type: mongoose.Schema.Types.ObjectId, ref: 'Tax' },
        name: String,
        rate: Number,
        effect: { type: String, enum: ['add', 'deduct'] },
        amount: Number,
      },
    ],
    total: {
      type: Number,
      required: true,
      default: 0,
    },
    withholdingType: {
      type: String,
      enum: [DISCOUNT_TYPE.PERCENTAGE, DISCOUNT_TYPE.NOMINAL],
      default: null,
    },
    withholdingValue: {
      type: Number,
      default: 0,
    },
    withholdingAmount: {
      type: Number,
      default: 0,
    },
    withholdingAccount: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      autopopulate: true,
      default: null,
    },
    finalAmount: {
      type: Number,
      required: true,
      default: 0,
    },
    paidAmount: {
      type: Number,
      default: 0,
    },
    initialPaidAmount: { type: Number, default: 0 },
    remainingAmount: {
      type: Number,
      default: 0,
    },
    lateFeeAmount: {
      type: Number,
      default: 0,
    },
    lateFeeRecognitionMode: { type: String, enum: ['ACCRUAL', 'ON_PAYMENT'], default: 'ACCRUAL' },
    lateFeeRecognitionActivatedAt: { type: Date, default: null },
    lateFeeLegacyBaseline: { type: mongoose.Schema.Types.Mixed, default: null },
    lateFeePaidAmount: {
      type: Number,
      default: 0,
    },
    // part of `finalAmount` taken off by posted sale returns that cut this invoice (informational: finalAmount is
    // already reduced by it)
    // "this charge for this period" of a Tagihan Rutin Massal invoice (see sale.recurring.js): one per customer
    recurringKey: { type: String, default: null },
    // part of `paidAmount` that is customer credit of a return, not cash (see saleReturn.credit.js)
    creditAppliedAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    returnedAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    adjustedAmount: {
      type: Number,
      required: true,
      default: 0,
    },
    attachments: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Medias',
        autopopulate: true,
      },
    ],
    message: {
      type: String,
      trim: true,
      default: '',
    },
    memo: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: Object.values(SALE_STATUS),
      default: SALE_STATUS.SENT,
    },
    // Accounting timeline marker used to reconstruct voids after a past check date.
    voidedAt: { type: Date, default: null },
    invoiceLink: {
      type: String,
      trim: true,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

saleSchema.plugin(toJSON);

// Ensure adjustedAmount is always present on the sale and every sale item in API responses
const originalToJSONTransform = saleSchema.options.toJSON && saleSchema.options.toJSON.transform;
saleSchema.options.toJSON = Object.assign(saleSchema.options.toJSON || {}, {
  transform(doc, ret, options) {
    if (originalToJSONTransform) {
      ret = originalToJSONTransform(doc, ret, options);
    }
    ret.adjustedAmount = typeof ret.adjustedAmount === 'number' ? ret.adjustedAmount : 0;
    // Draft / Belum Lunas / Lunas / Jatuh Tempo, derived so it stays correct as the due date passes
    ret.displayStatus = getDisplayStatus(ret);
    // Business rules for the edit / delete buttons live here, not in the frontend
    Object.assign(ret, getSaleActions(ret), getSaleFlags(ret));
    if (Array.isArray(ret.items)) {
      ret.items.forEach((item) => {
        item.adjustedAmount = typeof item.adjustedAmount === 'number' ? item.adjustedAmount : 0;
        // Unpaid part of the item, the cap for allocating a partial payment (same basis as auto-allocation)
        item.outstandingAmount = Math.max(0, (Number(item.amount) || 0) - (Number(item.paidAmount) || 0));
      });
    }
    // Unpaid late fee, the cap for the late-fee line of a partial payment
    ret.outstandingLateFee = Math.max(0, (Number(ret.lateFeeAmount) || 0) - (Number(ret.lateFeePaidAmount) || 0));
    return ret;
  },
});

const originalToObjectTransform = saleSchema.options.toObject && saleSchema.options.toObject.transform;
saleSchema.options.toObject = Object.assign(saleSchema.options.toObject || {}, {
  transform(doc, ret, options) {
    if (originalToObjectTransform) {
      ret = originalToObjectTransform(doc, ret, options);
    }
    ret.adjustedAmount = typeof ret.adjustedAmount === 'number' ? ret.adjustedAmount : 0;
    // Draft / Belum Lunas / Lunas / Jatuh Tempo, derived so it stays correct as the due date passes
    ret.displayStatus = getDisplayStatus(ret);
    if (Array.isArray(ret.items)) {
      ret.items.forEach((item) => {
        item.adjustedAmount = typeof item.adjustedAmount === 'number' ? item.adjustedAmount : 0;
      });
    }
    return ret;
  },
});
saleSchema.plugin(paginate);
saleSchema.plugin(autoPopulate);
saleSchema.plugin(mongooseDelete, {
  deletedAt: true,
});

saleSchema.pre('find', function () {
  this.where({
    deleted: false,
  });
});

saleSchema.pre('findOne', function () {
  this.where({
    deleted: false,
  });
});

saleSchema.pre('findById', function () {
  this.where({
    deleted: false,
  });
});

// Idempotency for invoices pushed from external systems (proapps): one sale per externalId per site
saleSchema.index(
  { site: 1, externalId: 1 },
  { unique: true, partialFilterExpression: { deleted: false, externalId: { $type: 'string' } } }
);
saleSchema.index(
  { site: 1, importKey: 1 },
  { unique: true, partialFilterExpression: { deleted: false, importKey: { $type: 'string' } } }
);

// finds the customers already billed for a recurring charge and period
saleSchema.index(
  { site: 1, customer: 1, recurringKey: 1 },
  { partialFilterExpression: { recurringKey: { $type: 'string' } } }
);

// Open receivables by site/customer, ordered by their due date.
saleSchema.index({ site: 1, status: 1, dueDate: 1, remainingAmount: 1 });
saleSchema.index({ site: 1, customer: 1, status: 1, dueDate: 1, remainingAmount: 1 });
saleSchema.index({ site: 1, transactionDate: 1, status: 1 });
// The aging report checks what changed since it was calculated.
saleSchema.index({ site: 1, updatedAt: 1 });

const Sale = mongoose.model('Sale', saleSchema);

module.exports = {
  Sale,
  saleSchema,
};
