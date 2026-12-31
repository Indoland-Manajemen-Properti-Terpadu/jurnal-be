const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { AMOUNT_TYPE } = require('../purchase/purchase.calc');
const { termSnapshotSchema } = require('../paymentTerm/paymentTerm.snapshot.model');
const { approvalFields } = require('../approval/approval.fields');
const { approvalNotifyPlugin } = require('../notification/approvalNotify.plugin');
const { expenseApprovalEvent, expenseEventActor } = require('./purchaseBill.expenseNotification');
const {
  BILL_STATUS,
  BILL_KIND,
  BILL_TYPE,
  EXPENSE_STAGE,
  BILL_SOURCE,
  VARIANCE_TYPE,
  CREDIT_SOURCE,
  ATTACHMENT_KIND,
} = require('./purchaseBill.constant');

const attachmentKindSchema = mongoose.Schema(
  {
    media: { type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: false, required: true },
    kind: { type: String, enum: Object.values(ATTACHMENT_KIND), required: true },
  },
  { _id: false }
);

const billItemSchema = mongoose.Schema({
  // the order line this line bills (none for a bill without order)
  purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', autopopulate: false, default: null },
  priceRevision: { type: Number, default: 0 },
  purchaseOrderItem: { type: mongoose.Schema.Types.ObjectId, default: null },
  // the receipt line (FPB/BAPP) this line bills (none for a line billed from the order)
  goodsReceipt: { type: mongoose.Schema.Types.ObjectId, ref: 'GoodsReceipt', autopopulate: false, default: null },
  goodsReceiptItem: { type: mongoose.Schema.Types.ObjectId, default: null },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', autopopulate: true, default: null },
  // posted to this account instead of the product's (a typed line, or the shipping line of an order)
  account: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
  // Biaya: a user-entered expense name (legacy records use category IDs) and the invoice gross amount.
  expenseCategory: { type: String, trim: true, default: '' },
  expenseGross: { type: Number, default: null, min: 0 },
  expensePpn: { type: Boolean, default: false },
  expenseTaxAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
  expenseWithholdingTax: { type: mongoose.Schema.Types.ObjectId, ref: 'Tax', autopopulate: true, default: null },
  expenseWithholdingAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
  expenseWithholdingAmount: { type: Number, default: 0, min: 0 },
  description: { type: String, trim: true, default: '' },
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
  // share of the freight (ongkir) of the bill, in proportion to the base of the line after discount
  freightAmount: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  // base amount (without tax)
  amount: { type: Number, required: true, min: 0 },
  // unbilled payable this line cleared when the bill was verified (0 for a draft)
  accrualCleared: { type: Number, default: 0 },
  // a down payment line (faktur DP): what it debited to Uang Muka Pembelian when the bill was verified
  advanceCost: { type: Number, default: 0 },
  // what this line holds back as retention (retensi): its termin's share, in proportion to the quantity billed
  retentionAmount: { type: Number, default: 0, min: 0 },
  // quantity returned to the vendor (purchase returns)
  returnedQty: { type: Number, default: 0, min: 0 },
});

const varianceSchema = mongoose.Schema(
  {
    type: { type: String, enum: Object.values(VARIANCE_TYPE), required: true },
    // empty for a difference in the invoice total
    purchaseOrder: { type: mongoose.Schema.Types.ObjectId },
    purchaseOrderItem: { type: mongoose.Schema.Types.ObjectId },
    expected: { type: Number, required: true },
    actual: { type: Number, required: true },
  },
  { _id: false }
);

const expenseLogSchema = mongoose.Schema(
  {
    action: { type: String, required: true, trim: true },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false, required: true },
    at: { type: Date, default: Date.now, required: true },
    note: { type: String, trim: true, default: '' },
    roleName: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const paidDirectSchema = mongoose.Schema(
  {
    date: { type: Date, required: true },
    source: { type: String, trim: true, default: '' },
    account: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, required: true },
  },
  { _id: false }
);

const purchaseBillSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    // `biaya` shares the vendor-bill collection so the payables and payment-request flows stay single-source.
    type: { type: String, enum: Object.values(BILL_TYPE), default: BILL_TYPE.INVOICE, required: true },
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    // number printed on the vendor's invoice
    vendorInvoiceNumber: { type: String, trim: true, default: '' },
    // total printed on the vendor's invoice (with tax, before our withholding); compared with the worked out total
    vendorInvoiceTotal: { type: Number, default: null, min: 0 },
    // number of the vendor's tax invoice (faktur pajak)
    taxInvoiceNumber: { type: String, trim: true, default: '' },
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true, autopopulate: true },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', autopopulate: false, default: null },
    expenseStage: { type: String, enum: [...Object.values(EXPENSE_STAGE), null], default: null },
    paidDirect: { type: paidDirectSchema, default: null },
    expenseReturnNote: { type: String, trim: true, default: '' },
    expenseLog: { type: [expenseLogSchema], default: [] },
    ...approvalFields,
    source: { type: String, enum: Object.values(BILL_SOURCE), required: true },
    // orders and receipts the lines come from (kept for filtering)
    purchaseOrders: [{ type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', autopopulate: false }],
    goodsReceipts: [{ type: mongoose.Schema.Types.ObjectId, ref: 'GoodsReceipt', autopopulate: false }],
    paymentTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentTerm', autopopulate: true, default: null },
    termSnapshot: { type: termSnapshotSchema, default: null },
    dueDate: { type: Date, required: true },
    isPriceIncludeTax: { type: Boolean, default: false },
    items: { type: [billItemSchema], default: [] },
    idempotencyKey: String,
    idempotencyHash: { type: String, private: true },
    freightSeparate: { type: Boolean },
    shipping: [
      {
        _id: false,
        poId: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder' },
        receiptId: { type: mongoose.Schema.Types.ObjectId, ref: 'GoodsReceipt' },
        allowanceAmount: Number,
        baseAmount: Number,
        amount: Number,
      },
    ],
    retentionTaxDetails: [
      {
        _id: false,
        tax: mongoose.Schema.Types.ObjectId,
        name: String,
        account: { type: mongoose.Schema.Types.ObjectId, ref: 'Account' },
        rate: Number,
        dppNumerator: Number,
        dppDenominator: Number,
        dppAmount: Number,
        impact: String,
        amount: Number,
      },
    ],
    shippingAllocations: [
      { _id: false, poId: mongoose.Schema.Types.ObjectId, itemId: mongoose.Schema.Types.ObjectId, amount: Number },
    ],
    shippingClearings: [
      { _id: false, poId: mongoose.Schema.Types.ObjectId, itemId: mongoose.Schema.Types.ObjectId, amount: Number },
    ],
    grossTotal: { type: Number },
    subtotal: { type: Number, default: 0 },
    discountType: { type: String, enum: [...Object.values(AMOUNT_TYPE), null], default: null },
    discountValue: { type: Number, default: 0, min: 0 },
    discountAmount: { type: Number, default: 0 },
    // freight (ongkir) the vendor invoices; it is part of the cost of the goods and of what is owed
    freightAmount: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    // retention held back from this bill (Cr Hutang Retensi); the PPh is worked out on the base less the retention
    retentionAmount: { type: Number, default: 0, min: 0 },
    withholdingType: { type: String, enum: [...Object.values(AMOUNT_TYPE), null], default: null },
    withholdingValue: { type: Number, default: 0, min: 0 },
    withholdingAmount: { type: Number, default: 0 },
    // account the PPh is credited to (default: the `purchase_withholding_payable` mapping) and its code, e.g. PPh23
    withholdingAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
    withholdingTaxCode: { type: String, trim: true, default: '' },
    // BILL: a vendor bill; RETENTION_RELEASE: pays out the retention of an order after its maintenance period
    kind: { type: String, enum: Object.values(BILL_KIND), default: BILL_KIND.BILL },
    // release of retention: the order, the final handover (BAST) it needs and its date
    retentionRelease: {
      purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', autopopulate: false },
      bastNumber: { type: String, trim: true },
      bastDate: { type: Date },
      // PPh rate of the release, in percent (that of the termin bills)
      withholdingPercent: { type: Number, default: 0 },
    },
    // total - retention - withholding: what the vendor is finally owed
    finalAmount: { type: Number, default: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    // returns applied to this bill (what the return took off what is owed)
    returnedAmount: { type: Number, default: 0, min: 0 },
    // net amount and withholding returned so far: the withholding of a return follows the returned net amount
    returnedNet: { type: Number, default: 0, min: 0 },
    returnedWithholding: { type: Number, default: 0, min: 0 },
    // advances (down payments) and credit of other returns applied to this bill
    creditAppliedAmount: { type: Number, default: 0, min: 0 },
    creditApplications: {
      type: [
        {
          source: { type: String, enum: Object.values(CREDIT_SOURCE), required: true },
          // the down payment request or the purchase return the credit comes from
          sourceId: { type: mongoose.Schema.Types.ObjectId, required: true },
          amount: { type: Number, required: true, min: 0.01 },
          appliedAt: { type: Date, required: true },
          appliedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
          // journal of an advance applied (a credit of a return needs none)
          journalTransaction: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'JournalTransaction',
            autopopulate: false,
            default: null,
          },
          voided: { type: Boolean, default: false },
          voidedAt: { type: Date },
        },
      ],
      default: [],
    },
    remainingAmount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: Object.values(BILL_STATUS), default: BILL_STATUS.DRAFT },
    // differences from the order found when the bill was made; AP must confirm them when verifying
    variances: { type: [varianceSchema], default: [] },
    varianceAcknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    // accounts payable account of the verification journal; payments debit the same account
    payableAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
    journalTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransaction',
      autopopulate: false,
      default: null,
    },
    inventoryVarianceReclassificationJournal: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransaction',
      autopopulate: false,
      default: null,
    },
    verifiedAt: { type: Date },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    bookedAt: { type: Date },
    bookedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    tags: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tag', autopopulate: false }],
    memo: { type: String, trim: true, default: '' },
    attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
    // what each attachment is (vendor invoice, tax invoice, other); a media without an entry is OTHER
    attachmentKinds: { type: [attachmentKindSchema], default: [] },
    voidReason: { type: String, trim: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
  },
  { timestamps: true }
);

purchaseBillSchema.index(
  { site: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);
purchaseBillSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
purchaseBillSchema.index({ site: 1, type: 1, expenseStage: 1, transactionDate: -1 });
purchaseBillSchema.index({ site: 1, type: 1, expenseStage: 1, bookedAt: -1 });
purchaseBillSchema.index({ site: 1, status: 1, dueDate: 1 });
purchaseBillSchema.index({ site: 1, vendor: 1 });
purchaseBillSchema.index({ site: 1, kind: 1, 'retentionRelease.purchaseOrder': 1 });
purchaseBillSchema.index({ site: 1, purchaseOrders: 1 });
purchaseBillSchema.index({ site: 1, 'items.purchaseOrder': 1 });
purchaseBillSchema.index({ site: 1, goodsReceipts: 1 });
// The aging report checks what changed since it was calculated.
purchaseBillSchema.index({ site: 1, updatedAt: 1 });

purchaseBillSchema.plugin(toJSON);
purchaseBillSchema.plugin(paginate);
purchaseBillSchema.plugin(autoPopulate);
purchaseBillSchema.plugin(mongooseDelete, { deletedAt: true });
purchaseBillSchema.plugin(approvalNotifyPlugin, {
  label: 'Biaya',
  numberField: 'transactionNumber',
  link: (doc) => `/finance/cost/${doc.id}`,
  when: (doc) => doc.type === BILL_TYPE.EXPENSE,
  resolveEvent: expenseApprovalEvent,
  actorForEvent: expenseEventActor,
});

purchaseBillSchema.pre('find', function () {
  this.where({ deleted: false });
});
purchaseBillSchema.pre('findOne', function () {
  this.where({ deleted: false });
});
purchaseBillSchema.pre('countDocuments', function () {
  this.where({ deleted: false });
});

const PurchaseBill = mongoose.model('PurchaseBill', purchaseBillSchema);

module.exports = { PurchaseBill, purchaseBillSchema };
