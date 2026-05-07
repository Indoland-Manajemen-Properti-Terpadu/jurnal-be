const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const paymentTermSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    name: { type: String, required: true, trim: true },
    days: { type: Number, required: true, min: 0, default: 0 },
    isDefault: { type: Boolean, default: false },
  },
  {
    timestamps: true,
  }
);

paymentTermSchema.plugin(toJSON);
paymentTermSchema.plugin(paginate);
paymentTermSchema.plugin(autoPopulate);
paymentTermSchema.plugin(mongooseDelete, { deletedAt: true });

paymentTermSchema.pre('find', function () {
  this.where({ deleted: false });
});

paymentTermSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

paymentTermSchema.pre('findById', function () {
  this.where({ deleted: false });
});

const PaymentTerm = mongoose.model('PaymentTerm', paymentTermSchema);

module.exports = { PaymentTerm, paymentTermSchema };
