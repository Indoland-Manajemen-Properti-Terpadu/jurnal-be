const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { RETURN_STATUS, RETURN_SETTLEMENT } = require('./purchaseReturn.constant');

const returnItemSchema = mongoose.Schema({
  // the bill item that is returned
  billItem: { type: mongoose.Schema.Types.ObjectId, required: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', autopopulate: true, default: null },
  description: { type: String, trim: true, default: '' },
  unit: { type: mongoose.Schema.Types.ObjectId, ref: 'Unit', autopopulate: true, default: null },
  quantity: { type: Number, required: true, min: 0.01 },
  // the returned part of the bill line: amount before discount, its discount and its tax
  amount: { type: Number, default: 0 },
  discountAmount: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  taxDetails: [
    {
      _id: false,
      tax: { type: mongoose.Schema.Types.ObjectId, ref: 'Tax', autopopulate: false },
      account: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
      name: String,
      rate: Number,
      impact: String,
      dppNumerator: Number,
      dppDenominator: Number,
      dppAmount: Number,
      amount: Number,
    },
  ],
});

const purchaseReturnSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true, autopopulate: true },
    bill: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseBill', required: true, autopopulate: false },
    reason: { type: String, trim: true, required: true },
    settlement: { type: String, enum: Object.values(RETURN_SETTLEMENT), default: RETURN_SETTLEMENT.DEDUCT },
    // where the goods leave from; recorded only, purchases do not move stock yet
    warehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', autopopulate: true, default: null },
    items: { type: [returnItemSchema], default: [] },
    // worked out from the bill when the return is made and again when it is posted
    amount: { type: Number, default: 0 },
    discountAmount: { type: Number, default: 0 },
    net: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    withholdingAmount: { type: Number, default: 0 },
    // what the return takes off what is owed to the vendor (debit note amount)
    finalAmount: { type: Number, default: 0 },
    // part taken off the bill itself; the rest is credit with the vendor, usable on other bills
    appliedToBill: { type: Number, default: 0, min: 0 },
    creditUsed: { type: Number, default: 0, min: 0 },
    creditRemaining: { type: Number, default: 0, min: 0 },
    // money the vendor paid back (taken from the credit), with its journal (Dr cash/bank, Cr accounts payable)
    refundAmount: { type: Number, default: 0, min: 0 },
    refundDate: { type: Date },
    refundAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: false, default: null },
    refundJournal: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalTransaction', autopopulate: false, default: null },
    status: { type: String, enum: Object.values(RETURN_STATUS), default: RETURN_STATUS.DRAFT },
    journalTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransaction',
      autopopulate: false,
      default: null,
    },
    postedAt: { type: Date },
    postedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    memo: { type: String, trim: true, default: '' },
    attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
    voidReason: { type: String, trim: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
  },
  { timestamps: true }
);

purchaseReturnSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
purchaseReturnSchema.index({ site: 1, bill: 1, status: 1 });
purchaseReturnSchema.index({ site: 1, vendor: 1, status: 1 });

purchaseReturnSchema.plugin(toJSON);
purchaseReturnSchema.plugin(paginate);
purchaseReturnSchema.plugin(autoPopulate);
purchaseReturnSchema.plugin(mongooseDelete, { deletedAt: true });

purchaseReturnSchema.pre('find', function () {
  this.where({ deleted: false });
});
purchaseReturnSchema.pre('findOne', function () {
  this.where({ deleted: false });
});
purchaseReturnSchema.pre('countDocuments', function () {
  this.where({ deleted: false });
});

const PurchaseReturn = mongoose.model('PurchaseReturn', purchaseReturnSchema);

module.exports = { PurchaseReturn, purchaseReturnSchema };
