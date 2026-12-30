const mongoose = require('mongoose');
const { toJSON, mongooseDelete } = require('../../models/plugins');

const importBatchSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true },
    kind: {
      type: String,
      enum: [
        'ACCOUNT',
        'JOURNAL',
        'PURCHASE_REQUEST',
        'EXPENSE',
        'PRODUCT',
        'PRODUCT_CATEGORY',
        'UNIT',
        'WAREHOUSE',
        'CONTACT',
        'PAYMENT_TERM',
        'PAYMENT_METHOD',
        'TAX',
        'NUMBER_FORMAT',
        'SALE_INVOICE',
        'ASSET',
      ],
      required: true,
    },
    fingerprint: { type: String, required: true },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    imported: { type: Number, required: true },
    importedLines: { type: Number, required: true },
  },
  { timestamps: true }
);
// The receipt remains unique even if a record is later soft deleted.
importBatchSchema.index({ site: 1, kind: 1, fingerprint: 1 }, { unique: true });
importBatchSchema.plugin(toJSON);
importBatchSchema.plugin(mongooseDelete, { deletedAt: true });
importBatchSchema.pre('find', function () {
  this.where({ deleted: false });
});
importBatchSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

module.exports = { ImportBatch: mongoose.model('ImportBatch', importBatchSchema) };
