const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { approvalFields } = require('../purchase/purchaseApproval.fields');
const { PR_STATUS, PROCUREMENT_MODE } = require('./purchaseRequest.constant');

const requestItemSchema = mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', autopopulate: true, default: null },
  description: { type: String, trim: true, default: '' },
  quantity: { type: Number, required: true, min: 0.01 },
  unit: { type: mongoose.Schema.Types.ObjectId, ref: 'Unit', autopopulate: true, default: null },
  estimatedPrice: { type: Number, min: 0, default: 0 },
});

const quotationItemSchema = mongoose.Schema(
  {
    // the PR item this price is for
    requestItem: { type: mongoose.Schema.Types.ObjectId, required: true },
    quantity: { type: Number, required: true, min: 0.01 },
    unitPrice: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const quotationSchema = mongoose.Schema({
  vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact', required: true, autopopulate: true },
  quotationNumber: { type: String, trim: true, default: '' },
  quotationDate: { type: Date },
  validUntil: { type: Date },
  items: { type: [quotationItemSchema], default: [] },
  total: { type: Number, default: 0, min: 0 },
  notes: { type: String, trim: true, default: '' },
});

const purchaseRequestSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    transactionNumber: { type: String, required: true, trim: true },
    transactionDate: { type: Date, required: true },
    requiredDate: { type: Date },
    department: { type: String, trim: true, default: '' },
    purpose: { type: String, trim: true, default: '' },
    procurementMode: { type: String, enum: Object.values(PROCUREMENT_MODE), required: true },
    items: { type: [requestItemSchema], default: [] },
    quotations: { type: [quotationSchema], default: [] },
    selectedQuotation: { type: mongoose.Schema.Types.ObjectId, default: null },
    status: { type: String, enum: Object.values(PR_STATUS), default: PR_STATUS.DRAFT },
    memo: { type: String, trim: true, default: '' },
    attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
    // set when the PR became a PO
    purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', autopopulate: false, default: null },
    cancelReason: { type: String, trim: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    ...approvalFields,
  },
  { timestamps: true }
);

purchaseRequestSchema.index({ site: 1, transactionNumber: 1 }, { unique: true });
purchaseRequestSchema.index({ site: 1, status: 1, transactionDate: -1 });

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

const PurchaseRequest = mongoose.model('PurchaseRequest', purchaseRequestSchema);

module.exports = { PurchaseRequest, purchaseRequestSchema };
