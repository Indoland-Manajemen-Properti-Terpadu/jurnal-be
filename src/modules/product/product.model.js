const mongoose = require('mongoose');
const crypto = require('crypto');
const moment = require('moment');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');
const { PRODUCT_TYPE_VALUES, DEFAULT_PRODUCT_TYPE } = require('./product.rules');

const productSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    productCategory: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductCategory', autopopulate: true },
    tags: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tag', autopopulate: true }],
    unit: { type: mongoose.Schema.Types.ObjectId, ref: 'Unit', autopopulate: true },
    name: { type: String, required: true, trim: true },
    // Jenis produk: goods (barang) atau service (jasa). Jasa tidak bisa dilacak stoknya.
    productType: { type: String, enum: PRODUCT_TYPE_VALUES, default: DEFAULT_PRODUCT_TYPE },
    description: { type: String, trim: true, maxlength: 500 },
    sku: { type: String },
    external_code: { type: String, trim: true },
    image: { type: String },
    buyingInfo: {
      isPurchased: { type: Boolean, default: false },
      unit: { type: mongoose.Schema.Types.ObjectId, ref: 'Unit', autopopulate: true },
      unitPrice: { type: Number },
      purchaseAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account' },
      purchaseTax: { type: mongoose.Schema.Types.ObjectId, ref: 'Tax' },
      accountPayable: { type: mongoose.Schema.Types.ObjectId, ref: 'Account' },
    },
    sellingInfo: {
      isSold: { type: Boolean, default: false },
      unit: { type: mongoose.Schema.Types.ObjectId, ref: 'Unit', autopopulate: true },
      unitPrice: { type: Number },
      salesAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account' },
      salesTax: { type: mongoose.Schema.Types.ObjectId, ref: 'Tax' },
      accountReceivable: { type: mongoose.Schema.Types.ObjectId, ref: 'Account' },
    },
    inventoryInfo: {
      isTracked: { type: Boolean, default: false },
      inventoryAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account' },
      minStock: { type: Number, default: 0 },
    },
  },
  {
    timestamps: true,
  }
);

// SKU unik per site untuk produk yang belum dihapus. `sparse` tidak boleh digabung dengan partialFilterExpression
// (MongoDB menolaknya sehingga index tidak pernah terbentuk). Pengecekan utama tetap di service (tanpa beda huruf besar/kecil);
// index ini menjaga request bersamaan. Index gagal dibuat selama masih ada SKU dobel: bereskan dulu datanya.
productSchema.index(
  { site: 1, sku: 1 },
  { unique: true, partialFilterExpression: { deleted: false, sku: { $type: 'string' } } }
);
productSchema.index({ site: 1, tags: 1 });

productSchema.plugin(toJSON);
productSchema.plugin(paginate);
productSchema.plugin(autoPopulate);
productSchema.plugin(mongooseDelete, {
  deletedAt: true,
});

productSchema.pre('validate', async function (next) {
  if (!this.sku) {
    this.sku = `SKU-${moment().format('YYYYMMDD-HHmmss')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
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
