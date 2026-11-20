const mongoose = require('mongoose');
const { toJSON, paginate } = require('../../models/plugins');

/** Who changed what on a warehouse and when (field, from, to). Append only. */
const warehouseAuditLogSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    warehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true, autopopulate: false },
    action: {
      type: String,
      enum: ['CREATE', 'UPDATE', 'SET_DEFAULT', 'ACTIVATE', 'DEACTIVATE', 'MIN_STOCK', 'DELETE'],
      required: true,
    },
    changes: [{ _id: false, field: String, from: mongoose.Schema.Types.Mixed, to: mongoose.Schema.Types.Mixed }],
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

warehouseAuditLogSchema.index({ site: 1, warehouse: 1, createdAt: -1 });
warehouseAuditLogSchema.plugin(toJSON);
warehouseAuditLogSchema.plugin(paginate);

const WarehouseAuditLog = mongoose.model('WarehouseAuditLog', warehouseAuditLogSchema);

module.exports = { WarehouseAuditLog };
