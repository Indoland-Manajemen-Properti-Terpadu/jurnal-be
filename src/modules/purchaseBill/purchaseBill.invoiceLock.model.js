const mongoose = require('mongoose');
const { toJSON, mongooseDelete } = require('../../models/plugins');

// A transaction cursor, not a claim: VOID/deleted invoices can reuse their number without deleting this row.
const schema = new mongoose.Schema({ _id: String, revision: { type: Number, default: 0 } }, { timestamps: true });
schema.plugin(toJSON);
schema.plugin(mongooseDelete, { deletedAt: true });
schema.pre('find', function () {
  this.where({ deleted: false });
});
schema.pre('findOne', function () {
  this.where({ deleted: false });
});

const PurchaseBillInvoiceLock = mongoose.model('PurchaseBillInvoiceLock', schema);

module.exports = { PurchaseBillInvoiceLock };
