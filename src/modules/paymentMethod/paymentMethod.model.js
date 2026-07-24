const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const paymentMethodSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    name: { type: String, required: true, trim: true },
    external_id: { type: String, trim: true, default: null },
    adminFee: { type: Number, default: 0 },
    isDefault: { type: Boolean, default: false },
    defaultAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: true, default: null },
    feeAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: true, default: null },
  },
  {
    timestamps: true,
  }
);

paymentMethodSchema.plugin(toJSON);
paymentMethodSchema.plugin(paginate);
paymentMethodSchema.plugin(autoPopulate);
paymentMethodSchema.plugin(mongooseDelete, { deletedAt: true });

paymentMethodSchema.pre('find', function () {
  this.where({ deleted: false });
});

paymentMethodSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

paymentMethodSchema.pre('findById', function () {
  this.where({ deleted: false });
});

paymentMethodSchema.index(
  { external_id: 1, site: 1 },
  { unique: true, partialFilterExpression: { deleted: false, external_id: { $type: 'string' } } }
);

const PaymentMethod = mongoose.model('PaymentMethod', paymentMethodSchema);

module.exports = { PaymentMethod, paymentMethodSchema };
