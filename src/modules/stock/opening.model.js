const mongoose = require('mongoose');

const id = mongoose.Schema.Types.ObjectId;
const schema = new mongoose.Schema(
  {
    site: { type: id, required: true },
    warehouse: { type: id, required: true },
    warehouseName: String,
    number: { type: String, required: true },
    date: { type: Date, required: true },
    note: { type: String, trim: true, maxlength: 1000 },
    lines: [{ product: { type: id, required: true }, name: String, quantity: Number, unitCost: Number }],
    status: { type: String, enum: ['pending', 'posted', 'void', 'rejected'], default: 'pending' },
    active: { type: Boolean, default: true },
    warning: Boolean,
    createdBy: id,
    approvedBy: id,
    approvedAt: Date,
    closedBy: id,
    reason: String,
    journal: id,
  },
  { timestamps: true, optimisticConcurrency: true }
);
schema.index({ site: 1, number: 1 }, { unique: true });
// One live reservation per warehouse/product, including requests racing for approval.
schema.index({ site: 1, warehouse: 1, 'lines.product': 1 }, { unique: true, partialFilterExpression: { active: true } });
module.exports.StockOpening = mongoose.model('StockOpening', schema);
