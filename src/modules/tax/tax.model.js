const mongoose = require('mongoose');
const crypto = require('crypto');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const taxSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: true },
    taxCode: { type: String, unique: true },
    name: { type: String, required: true, trim: true },
    // No schema default: legacy records without a saved type are classified by their name until edited.
    // Keep `pph` readable for older records; new settings use `ppn` or `other`.
    taxType: { type: String, enum: ['ppn', 'other', 'pph'] },
    rate: { type: Number, required: true, min: 0, max: 100 },
    dppNumerator: { type: Number, min: 1, default: 1 },
    dppDenominator: { type: Number, min: 1, default: 1 },
    purchaseImpact: { type: String, enum: ['add', 'deduct'], default: 'add' },
    isActive: { type: Boolean, default: true },
    description: { type: String, trim: true, default: null },
    salesAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: true, default: null },
    purchaseAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: true, default: null },
  },
  {
    timestamps: true,
  }
);

taxSchema.plugin(toJSON);
taxSchema.plugin(paginate);
taxSchema.plugin(autoPopulate);
taxSchema.plugin(mongooseDelete, {
  deletedAt: true,
});

taxSchema.pre('validate', async function (next) {
  if (!this.taxCode) {
    this.taxCode = `TAX-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  }
  next();
});

taxSchema.pre('find', function () {
  this.where({ deleted: false });
});

taxSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

taxSchema.pre('findById', function () {
  this.where({ deleted: false });
});

const Tax = mongoose.model('Tax', taxSchema);

module.exports = { Tax, taxSchema };
