const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { approvalFields } = require('../approval/approval.fields');
const { termSnapshotSchema } = require('../paymentTerm/paymentTerm.snapshot.model');
const {
  PR_STATUS,
  ITEM_KIND,
  PROCUREMENT_ROUTE,
  PROCUREMENT_STATUS,
  PROCUREMENT_REJECT_KIND,
} = require('./purchaseRequest.constant');
const { approvalNotifyPlugin } = require('../notification/approvalNotify.plugin');

const userRef = { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false };

const requestItemSchema = mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', autopopulate: true, default: null },
  kind: { type: String, enum: Object.values(ITEM_KIND), default: ITEM_KIND.GOODS },
  description: { type: String, trim: true, default: '' },
  specification: { type: String, trim: true, default: '' },
  quantity: { type: Number, required: true, min: 0.01 },
  unit: { type: mongoose.Schema.Types.ObjectId, ref: 'Unit', autopopulate: true, default: null },
});

const quoteLineSchema = mongoose.Schema(
  {
    // the request item this price is for
    requestItem: { type: mongoose.Schema.Types.ObjectId, required: true },
    unitPrice: { type: Number, required: true, min: 0 },
    // negotiated price of the winner (null: the quoted price)
    finalPrice: { type: Number, min: 0, default: null },
    specification: { type: String, trim: true, default: '' },
    tax: { type: mongoose.Schema.Types.ObjectId, ref: 'Tax', autopopulate: true, default: null },
    taxes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tax', autopopulate: true }],
    taxRules: [
      {
        _id: false,
        tax: { type: mongoose.Schema.Types.ObjectId, ref: 'Tax', autopopulate: false },
        name: String,
        account: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
        rate: Number,
        dppNumerator: Number,
        dppDenominator: Number,
        impact: { type: String, enum: ['add', 'deduct'] },
      },
    ],
  },
  { _id: false }
);

const quoteSchema = mongoose.Schema({
  vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true, autopopulate: true },
  quotationNumber: { type: String, trim: true, default: '' },
  validUntil: { type: Date },
  description: { type: String, trim: true, default: '' },
  attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
  paymentTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentTerm', autopopulate: false, default: null },
  termSnapshot: { type: termSnapshotSchema, default: null },
  // days from the order to delivery
  leadDays: { type: Number, min: 0, default: 0 },
  warranty: { type: String, trim: true, default: '' },
  // false: the order is not received with a FPB/BAPP, its bill is recorded straight from the PO/SPK
  withReceipt: { type: Boolean, default: true },
  isPriceIncludeTax: { type: Boolean, default: false },
  discountAmount: { type: Number, min: 0, default: 0 },
  // the discount as typed: rupiah or percent of the subtotal (`procurement.rules.quoteDiscountOf`)
  discountType: { type: String, enum: ['nominal', 'percentage', null], default: null },
  discountValue: { type: Number, min: 0, default: 0 },
  shippingMode: { type: String, enum: ['once', 'split', 'perTerm'], default: 'once' },
  shippingStops: { type: Number, min: 1, max: 24 },
  shippingAmount: { type: Number, min: 0, default: 0 },
  lines: { type: [quoteLineSchema], default: [] },
  // 1 (worst) to 5 (best) per criterion, see `SCORE_CRITERIA`
  scores: {
    price: { type: Number, min: 1, max: 5 },
    spec: { type: Number, min: 1, max: 5 },
    delivery: { type: Number, min: 1, max: 5 },
    term: { type: Number, min: 1, max: 5 },
  },
});

const procurementSchema = mongoose.Schema(
  {
    route: { type: String, enum: [...Object.values(PROCUREMENT_ROUTE), null], default: null },
    singleReason: { type: String, trim: true, default: '' },
    // a bidding with fewer quotations than needed
    belowMinQuotesReason: { type: String, trim: true, default: '' },
    quotes: { type: [quoteSchema], default: [] },
    // the winning vendor (one vendor for the whole request)
    winner: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', autopopulate: false, default: null },
    // why the winner was chosen (required when it is not the cheapest)
    reason: { type: String, trim: true, default: '' },
    negotiationNote: { type: String, trim: true, default: '' },
    // proof of the negotiation of a bidding (chat, minutes), uploaded with `target: negotiation`
    negotiationAttachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
    // winners whose procurement the approver rejected: they cannot be chosen as the winner of this request again
    rejectedWinners: {
      type: [
        {
          _id: false,
          vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', autopopulate: false },
          route: { type: String },
          amount: { type: Number, default: 0 },
          reason: { type: String, trim: true },
          rejectedAt: { type: Date },
          rejectedBy: userRef,
        },
      ],
      default: [],
    },
    rejectionHistory: {
      type: [
        {
          _id: false,
          rejectKind: { type: String, enum: Object.values(PROCUREMENT_REJECT_KIND), required: true },
          reason: { type: String, required: true },
          rejectedAt: { type: Date, required: true },
          rejectedBy: userRef,
          winner: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', autopopulate: false, default: null },
          amount: { type: Number, default: 0 },
          snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
          legacy: { type: Boolean, default: false },
        },
      ],
      default: [],
    },
    revisionNote: { type: String, trim: true, default: '' },
    revisionCount: { type: Number, default: 0 },
    status: { type: String, enum: Object.values(PROCUREMENT_STATUS), default: PROCUREMENT_STATUS.DRAFT },
    // total of the winning quotation when it was submitted (the amount of the approval)
    amount: { type: Number, default: 0 },
    routedAt: { type: Date },
    routedBy: userRef,
    submittedBy: userRef,
    approvedAt: { type: Date },
  },
  { _id: false }
);

/**
 * Purchase request (FPPBJ). Verification has its own approval state; the top-level approval fields belong to
 * procurement (step `PURCHASE_PROCUREMENT`).
 */
const purchaseRequestSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    // date the goods or services are needed
    requiredDate: { type: Date },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', autopopulate: true, default: null },
    purpose: { type: String, trim: true, default: '' },
    // where the goods are delivered; set for a request with goods, null for services only. It passes on to the order
    deliveryWarehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', autopopulate: false, default: null },
    // internal memo (IOM) that backs the request
    iom: {
      number: { type: String, trim: true, default: '' },
      date: { type: Date },
      attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
    },
    // the staff member the request is for (the maker unless given)
    requester: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    items: { type: [requestItemSchema], default: [] },
    status: { type: String, enum: Object.values(PR_STATUS), default: PR_STATUS.DRAFT },
    memo: { type: String, trim: true, default: '' },
    attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
    submittedOn: { type: Date },
    verifiedAt: { type: Date },
    verifiedBy: userRef,
    returnedAt: { type: Date },
    returnedBy: userRef,
    returnNote: { type: String, trim: true, default: '' },
    requestApproval: {
      type: mongoose.Schema({ ...approvalFields, createdBy: userRef }, { _id: false }),
      default: () => ({}),
    },
    procurement: { type: procurementSchema, default: () => ({}) },
    // orders made from the approved procurement
    purchaseOrders: [{ type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', autopopulate: false }],
    cancelReason: { type: String, trim: true },
    createdBy: userRef,
    updatedBy: userRef,
    ...approvalFields,
  },
  { timestamps: true }
);

purchaseRequestSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
purchaseRequestSchema.index({ site: 1, status: 1, transactionDate: -1 });
purchaseRequestSchema.index({ site: 1, requester: 1 });

purchaseRequestSchema.plugin(toJSON);
purchaseRequestSchema.plugin(paginate);
purchaseRequestSchema.plugin(autoPopulate);
purchaseRequestSchema.plugin(mongooseDelete, { deletedAt: true });

purchaseRequestSchema.pre('find', function () {
  this.where({ deleted: false });
});
purchaseRequestSchema.pre('findOne', function () {
  this.where({ deleted: false });
});
purchaseRequestSchema.pre('countDocuments', function () {
  this.where({ deleted: false });
});

purchaseRequestSchema.plugin(approvalNotifyPlugin, {
  label: 'Permintaan pembelian',
  numberField: 'transactionNumber',
  link: (d) => `/purchase/requests/${d.id}`,
});
const PurchaseRequest = mongoose.model('PurchaseRequest', purchaseRequestSchema);

module.exports = { PurchaseRequest, purchaseRequestSchema };
