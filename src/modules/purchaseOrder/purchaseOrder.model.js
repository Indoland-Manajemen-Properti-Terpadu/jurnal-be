const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { AMOUNT_TYPE } = require('../purchase/purchase.calc');
const { termSnapshotSchema } = require('../paymentTerm/paymentTerm.snapshot.model');
const { approvalFields } = require('../approval/approval.fields');
const { SCHEDULE_KIND } = require('../paymentTerm/paymentTerm.schedule');
const { PO_STATUS } = require('./purchaseOrder.constant');

const userRef = { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false };

const orderItemSchema = mongoose.Schema({
  kind: { type: String, enum: ['GOODS', 'SERVICE'] },
  reorderSourceItem: { type: mongoose.Schema.Types.ObjectId },
  priceRevision: { type: Number, default: 0 },
  billingBasis: mongoose.Schema.Types.Mixed,
  freightAccruedAmount: Number,
  freightBilledAmount: Number,
  previousUnitPrice: { type: Number, min: 0 },
  // the request item this line came from (null for the shipping line)
  requestItem: { type: mongoose.Schema.Types.ObjectId, default: null },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', autopopulate: true, default: null },
  // posted to this account instead of the product's (the shipping line)
  account: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
  description: { type: String, trim: true, default: '' },
  specification: { type: String, trim: true, default: '' },
  quantity: { type: Number, required: true, min: 0.01 },
  unit: { type: mongoose.Schema.Types.ObjectId, ref: 'Unit', autopopulate: true, default: null },
  unitPrice: { type: Number, required: true, min: 0 },
  tax: { type: mongoose.Schema.Types.ObjectId, ref: 'Tax', autopopulate: true, default: null },
  taxes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tax', autopopulate: true }],
  taxDetails: [
    {
      _id: false,
      tax: { type: mongoose.Schema.Types.ObjectId, ref: 'Tax', autopopulate: false },
      account: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
      name: String,
      rate: Number,
      dppNumerator: Number,
      dppDenominator: Number,
      dppAmount: Number,
      impact: { type: String, enum: ['add', 'deduct'] },
      amount: Number,
    },
  ],
  // share of the document discount (the tax is worked out after it)
  discountAmount: { type: Number, default: 0 },
  // share of the freight (ongkir) of the order, in proportion to the DPP of the line (goods only)
  freightAmount: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  // base amount (without tax)
  amount: { type: Number, required: true, min: 0 },
  // which part of the payment term this line is (termin, periode, retensi); FULL for a line billed at once
  schedule: {
    kind: { type: String, enum: Object.values(SCHEDULE_KIND), default: SCHEDULE_KIND.FULL },
    seq: { type: Number, default: 1 },
    of: { type: Number, default: 1 },
    percent: { type: Number },
    periodFrom: { type: Date },
    periodTo: { type: Date },
    // the part of the retention this termin holds back (Cr Hutang Retensi); released after the maintenance months
    retentionAmount: { type: Number, default: 0, min: 0 },
  },
  // billed without a receipt even when the order has receipts (down payment line, shipping)
  billOnly: { type: Boolean, default: false },
  receivedQty: { type: Number, default: 0, min: 0 },
  // quantity of service acceptances (BAPP) waiting for approval: held so it is not received twice
  pendingQty: { type: Number, default: 0, min: 0 },
  billedQty: { type: Number, default: 0, min: 0 },
  // unbilled payable posted by receipts (value of the received quantity) and cleared by verified bills
  accruedAmount: { type: Number, default: 0, min: 0 },
  accrualClearedAmount: { type: Number, default: 0, min: 0 },
  // quantity of verified bills, which have cleared the accrual
  clearedQty: { type: Number, default: 0, min: 0 },
});

const advanceCancellationSchema = mongoose.Schema(
  {
    status: { type: String, enum: ['PENDING_APPROVAL', 'APPROVED', 'REJECTED'], default: 'PENDING_APPROVAL' },
    requestedAt: { type: Date },
    createdBy: userRef,
    canceledAt: { type: Date },
    canceledBy: userRef,
    reason: { type: String, trim: true },
    originalPaymentTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentTerm', autopopulate: false },
    originalTermSnapshot: { type: termSnapshotSchema },
    originalItems: { type: [orderItemSchema], default: [] },
    ...approvalFields,
  },
  { _id: false }
);

/** Purchase order (PO) or work order (SPK) made from an approved procurement. */
const purchaseOrderSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    // delivery date promised by the vendor (order date + lead days)
    expectedDate: { type: Date },
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true, autopopulate: true },
    purchaseRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseRequest', required: true, autopopulate: false },
    ...approvalFields,
    reorder: {
      type: new mongoose.Schema(
        {
          sourceOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', required: true },
          note: { type: String, trim: true, default: '' },
          sourceTotal: { type: Number, required: true },
          priceIncreased: { type: Boolean, required: true },
          totalIncreased: { type: Boolean, required: true },
          idempotencyKey: { type: String, required: true },
          submissionHash: { type: String, required: true },
        },
        { _id: false }
      ),
      default: undefined,
    },
    // the quotation of the procurement it was made from
    quote: { type: mongoose.Schema.Types.ObjectId, default: null },
    // every item is a service: a work order (SPK), received with a BAPP
    isService: { type: Boolean, default: false },
    // false: not received with a FPB/BAPP, billed straight from the order
    withReceipt: { type: Boolean, default: true },
    paymentTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentTerm', autopopulate: true, default: null },
    termSnapshot: { type: termSnapshotSchema, default: null },
    warehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', autopopulate: true, default: null },
    deliveryAddress: { type: String, trim: true, default: '' },
    warranty: { type: String, trim: true, default: '' },
    isPriceIncludeTax: { type: Boolean, default: false },
    items: { type: [orderItemSchema], default: [] },
    subtotal: { type: Number, default: 0 },
    discountType: { type: String, enum: [...Object.values(AMOUNT_TYPE), null], default: null },
    discountValue: { type: Number, default: 0, min: 0 },
    discountAmount: { type: Number, default: 0 },
    // freight the vendor charges for the goods, part of the cost of the stock (see the freight policy)
    freightSeparate: { type: Boolean },
    shippingMode: { type: String, enum: ['once', 'split', 'perTerm'] },
    shippingStops: { type: Number, min: 1, max: 24 },
    freightAmount: { type: Number, default: 0 },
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
    // down payment of the term (percent of the total)
    advanceAmount: { type: Number, default: 0 },
    // The original contract and lines remain available for audit after cancelling an unbilled DP.
    advanceCancellation: { type: advanceCancellationSchema, default: null },
    // faktur DP: what verified DP bills debited to Uang Muka Pembelian, and how much of it receipts moved to the cost
    advancePostedAmount: { type: Number, default: 0 },
    advanceRecognizedAmount: { type: Number, default: 0 },
    // retention (retensi): every termin bill holds back its share (Cr Hutang Retensi) until the maintenance months
    // after the last termin was paid; a release document then pays it out (see `purchase.retention.js`)
    retention: {
      percent: { type: Number, default: 0 },
      maintenanceMonths: { type: Number, default: 0 },
      maintenanceDuration: { type: Number, default: null },
      maintenanceUnit: { type: String, enum: ['day', 'month', 'year', null], default: null },
      // what the termin lines of the order hold back in all
      totalAmount: { type: Number, default: 0 },
      // held by verified termin bills / paid out by verified release documents
      heldAmount: { type: Number, default: 0 },
      releasedAmount: { type: Number, default: 0 },
      // PPh withheld by the termin bills and the base of it: the release is withheld at the same rate
      withheldWithholding: { type: Number, default: 0 },
      withholdingBase: { type: Number, default: 0 },
      // the day the last termin bill was paid: the maintenance months count from it
      maintenanceFrom: { type: Date, default: null },
    },
    status: { type: String, enum: Object.values(PO_STATUS), default: PO_STATUS.WAITING_RECEIPT },
    memo: { type: String, trim: true, default: '' },
    attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
    // sent to the vendor by email (with the PDF): when, by whom, to which addresses and with which note
    sentAt: { type: Date },
    sentBy: userRef,
    // true: emailed to the vendor by the app; false: only marked sent (the PDF went another way)
    sentByEmail: { type: Boolean, default: false },
    sentTo: { type: String, trim: true, default: '' },
    sentCc: [{ type: String, trim: true }],
    sentNote: { type: String, trim: true, default: '' },
    closedAt: { type: Date },
    closedBy: userRef,
    closeNote: { type: String, trim: true },
    voidReason: { type: String, trim: true },
    createdBy: userRef,
    updatedBy: userRef,
  },
  { timestamps: true }
);

purchaseOrderSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
purchaseOrderSchema.index({ site: 1, status: 1, transactionDate: -1 });
purchaseOrderSchema.index({ site: 1, vendor: 1 });
purchaseOrderSchema.index({ site: 1, purchaseRequest: 1 });
purchaseOrderSchema.index({ site: 1, 'reorder.sourceOrder': 1, status: 1 });

purchaseOrderSchema.index(
  { site: 1, 'reorder.sourceOrder': 1, 'reorder.idempotencyKey': 1 },
  { unique: true, partialFilterExpression: { 'reorder.idempotencyKey': { $type: 'string' } } }
);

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
