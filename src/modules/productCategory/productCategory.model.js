const mongoose = require('mongoose');
const crypto = require('crypto');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const productCategorySchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    categoryCode: { type: String, unique: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: null },
    isActive: { type: Boolean, default: true },
  },
  {
    timestamps: true,
  }
);

productCategorySchema.plugin(toJSON);
productCategorySchema.plugin(paginate);
productCategorySchema.plugin(autoPopulate);
productCategorySchema.plugin(mongooseDelete, {
  deletedAt: true,
});

productCategorySchema.pre('validate', async function (next) {
  if (!this.categoryCode) {
    this.categoryCode = `CAT-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  }
  next();
});

productCategorySchema.pre('find', function () {
  this.where({ deleted: false });
});

productCategorySchema.pre('findOne', function () {
  this.where({ deleted: false });
});

productCategorySchema.pre('findById', function () {
  this.where({ deleted: false });
});

const ProductCategory = mongoose.model('ProductCategory', productCategorySchema);

module.exports = { ProductCategory, productCategorySchema };
