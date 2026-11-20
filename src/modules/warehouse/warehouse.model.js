const mongoose = require('mongoose');
const { toJSON, paginate, mongooseDelete } = require('../../models/plugins');

const warehouseSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    // short code, unique per site, e.g. `GDG-01`
    code: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    address: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    postalCode: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    notes: { type: String, trim: true, default: '' },
    // person in charge
    picUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, autopopulate: false },
    // the warehouse used when a document does not name one; one per site
    isDefault: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
  },
  { timestamps: true }
);

warehouseSchema.index({ site: 1, code: 1 }, { unique: true, partialFilterExpression: { deleted: false } });
warehouseSchema.index(
  { site: 1, isDefault: 1 },
  { unique: true, partialFilterExpression: { isDefault: true, deleted: false } }
);

warehouseSchema.plugin(toJSON);
warehouseSchema.plugin(paginate);
warehouseSchema.plugin(mongooseDelete, { deletedAt: true });

warehouseSchema.pre('find', function () {
  this.where({ deleted: false });
});
warehouseSchema.pre('findOne', function () {
  this.where({ deleted: false });
});
warehouseSchema.pre('countDocuments', function () {
  this.where({ deleted: false });
});

const Warehouse = mongoose.model('Warehouse', warehouseSchema);

module.exports = { Warehouse, warehouseSchema };
