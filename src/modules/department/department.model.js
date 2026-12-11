const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

/** Department of a site (master data, Settings > Departemen): who a purchase request is for. */
const departmentSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    name: { type: String, required: true, trim: true },
    code: { type: String, trim: true, default: '' },
    description: { type: String, trim: true, default: '' },
    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', autopopulate: false },
  },
  { timestamps: true }
);

departmentSchema.index({ site: 1, name: 1 });

departmentSchema.plugin(toJSON);
departmentSchema.plugin(paginate);
departmentSchema.plugin(autoPopulate);
departmentSchema.plugin(mongooseDelete, { deletedAt: true });

departmentSchema.pre('find', function () {
  this.where({ deleted: false });
});
departmentSchema.pre('findOne', function () {
  this.where({ deleted: false });
});
departmentSchema.pre('countDocuments', function () {
  this.where({ deleted: false });
});

const Department = mongoose.model('Department', departmentSchema);

module.exports = { Department, departmentSchema };
