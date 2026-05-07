const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const paymentMethodSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    name: { type: String, required: true, trim: true },
    isDefault: { type: Boolean, default: false },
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

const PaymentMethod = mongoose.model('PaymentMethod', paymentMethodSchema);

module.exports = { PaymentMethod, paymentMethodSchema };
