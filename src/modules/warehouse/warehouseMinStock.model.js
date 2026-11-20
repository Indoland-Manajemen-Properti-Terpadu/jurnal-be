const mongoose = require('mongoose');
const { toJSON } = require('../../models/plugins');

/** Minimum stock of a product in one warehouse (dialog "Atur stok minimum"). No row means the product is not watched there. */
const warehouseMinStockSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    warehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true, autopopulate: false },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, autopopulate: false },
    minQty: { type: Number, required: true, min: 0 },
  },
  { timestamps: true }
);

warehouseMinStockSchema.index({ site: 1, warehouse: 1, product: 1 }, { unique: true });
warehouseMinStockSchema.plugin(toJSON);

const WarehouseMinStock = mongoose.model('WarehouseMinStock', warehouseMinStockSchema);

module.exports = { WarehouseMinStock };
