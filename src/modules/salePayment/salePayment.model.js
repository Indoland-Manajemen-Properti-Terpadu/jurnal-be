const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const salePaymentSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    sale: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale', required: true, autopopulate: true },
    depositAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', required: true, autopopulate: true },
    paymentMethod: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentMethod', autopopulate: true, default: null },
    paymentDate: { type: Date, required: true },
    dueDate: { type: Date, default: null },
    tags: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tag', autopopulate: true }],
    transactionNumber: { type: String, required: true, trim: true },
    memo: { type: String, trim: true, default: '' },
    deletionReason: { type: String, trim: true, maxlength: 500, default: null },
    attachments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Medias', autopopulate: true }],
    amount: { type: Number, required: true, min: 0 },
    lateFeeAmount: { type: Number, default: 0 },
    idempotencyKey: { type: String },
    requestFingerprint: { type: String },
    recognizedLateFeeAmount: { type: Number, default: 0 },
    lateFeeRecognitionJournal: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalTransaction', default: null },
    // Bagian dari `amount` yang melebihi sisa invoice, dijurnal ke mapping `sales_overpayment`.
    overpaymentAmount: { type: Number, default: 0, min: 0 },
    items: [
      {
        // _id of the sale item; the reliable identity (products made outside proapps have no external code)
        saleItem: { type: mongoose.Schema.Types.ObjectId, default: null },
        productExternalCode: { type: String, default: null },
        amount: { type: Number, required: true, min: 0 },
      },
    ],
    journalTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalTransaction',
      autopopulate: true,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

salePaymentSchema.plugin(toJSON);
salePaymentSchema.plugin(paginate);
salePaymentSchema.plugin(autoPopulate);
salePaymentSchema.plugin(mongooseDelete, { deletedAt: true });

salePaymentSchema.index({ site: 1, sale: 1, paymentDate: 1 });
salePaymentSchema.index(
  { site: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);
salePaymentSchema.index({ site: 1, paymentDate: -1 });
// The aging report checks what changed since it was calculated.
salePaymentSchema.index({ site: 1, updatedAt: 1 });

salePaymentSchema.pre('find', function () {
  this.where({ deleted: false });
});

salePaymentSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

salePaymentSchema.pre('findById', function () {
  this.where({ deleted: false });
});

const SalePayment = mongoose.model('SalePayment', salePaymentSchema);

module.exports = { SalePayment, salePaymentSchema };
