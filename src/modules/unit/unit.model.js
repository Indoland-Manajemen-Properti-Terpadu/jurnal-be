const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const unitSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: true },
    name: { type: String, required: true, trim: true },
    symbol: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: null },
  },
  {
    timestamps: true,
  }
);

unitSchema.plugin(toJSON);
unitSchema.plugin(paginate);
unitSchema.plugin(autoPopulate);
unitSchema.plugin(mongooseDelete, {
  deletedAt: true,
});

unitSchema.pre('find', function () {
  this.where({ deleted: false });
});

unitSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

unitSchema.pre('findById', function () {
  this.where({ deleted: false });
});

unitSchema.index({ site: 1, name: 1 }, { unique: true });

const Unit = mongoose.model('Unit', unitSchema);

module.exports = { Unit, unitSchema };
