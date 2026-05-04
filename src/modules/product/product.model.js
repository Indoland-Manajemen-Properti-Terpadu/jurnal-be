const mongoose = require('mongoose');
const crypto = require('crypto');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const productSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: true },
    productCode: { type: String, unique: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: null },
    productType: { type: String, enum: ['Barang', 'Jasa'], required: true },
    unit: { type: mongoose.Schema.Types.ObjectId, ref: 'Unit', autopopulate: true, default: null },
    buyPrice: { type: Number, default: 0, min: 0 },
    sellPrice: { type: Number, default: 0, min: 0 },
    tax: { type: mongoose.Schema.Types.ObjectId, ref: 'Tax', autopopulate: true, default: null },
    accountInventory: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: true, default: null },
    accountSales: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: true, default: null },
    accountPurchase: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', autopopulate: true, default: null },
    isActive: { type: Boolean, default: true },
  },
  {
    timestamps: true,
  }
);

productSchema.plugin(toJSON);
productSchema.plugin(paginate);
productSchema.plugin(autoPopulate);
productSchema.plugin(mongooseDelete, {
  deletedAt: true,
});

productSchema.pre('validate', async function (next) {
  if (!this.productCode) {
    this.productCode = `PRD-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  }
  next();
});

productSchema.pre('find', function () {
  this.where({ deleted: false });
});

productSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

productSchema.pre('findById', function () {
  this.where({ deleted: false });
});

const Product = mongoose.model('Product', productSchema);

module.exports = { Product, productSchema };
