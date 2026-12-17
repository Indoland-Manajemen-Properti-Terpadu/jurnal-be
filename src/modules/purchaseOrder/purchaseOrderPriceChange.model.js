const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { approvalFields } = require('../approval/approval.fields');

const itemSchema = mongoose.Schema(
  {
    purchaseOrderItem: { type: mongoose.Schema.Types.ObjectId, required: true },
    previousUnitPrice: { type: Number, required: true, min: 0 },
    newUnitPrice: { type: Number, required: true, min: 0 },
    // Snapshot of ordered quantity still awaiting a bill when this change was submitted.
    unbilledQty: { type: Number, min: 0 },
    unbilledReceivedQty: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const purchaseOrderPriceChangeSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', required: true, autopopulate: false },
    previousShippingStops: Number,
    newShippingStops: Number,
    previousFreightAmount: Number,
    newFreightAmount: Number,
    reason: { type: String, trim: true, required: true },
    vendorInvoiceNumber: { type: String, trim: true, default: '' },
    vendorInvoiceTotal: { type: Number, min: 0 },
    items: { type: [itemSchema], required: true },
    status: { type: String, enum: ['PENDING_APPROVAL', 'APPROVED', 'REJECTED'], default: 'PENDING_APPROVAL' },
    journalTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransaction',
      autopopulate: false,
      default: null,
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false, required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    rejectedApprovalStage: { type: Number, min: 0 },
    ...approvalFields,
  },
  { timestamps: true }
);

purchaseOrderPriceChangeSchema.index({ site: 1, purchaseOrder: 1, status: 1 });
purchaseOrderPriceChangeSchema.index(
  { site: 1, purchaseOrder: 1 },
  { unique: true, partialFilterExpression: { status: 'PENDING_APPROVAL' } }
);
purchaseOrderPriceChangeSchema.plugin(toJSON);
purchaseOrderPriceChangeSchema.plugin(paginate);
purchaseOrderPriceChangeSchema.plugin(autoPopulate);
purchaseOrderPriceChangeSchema.plugin(mongooseDelete, { deletedAt: true });
purchaseOrderPriceChangeSchema.pre('find', function () {
  this.where({ deleted: false });
});
purchaseOrderPriceChangeSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

const PurchaseOrderPriceChange = mongoose.model('PurchaseOrderPriceChange', purchaseOrderPriceChangeSchema);

module.exports = { PurchaseOrderPriceChange, purchaseOrderPriceChangeSchema };
