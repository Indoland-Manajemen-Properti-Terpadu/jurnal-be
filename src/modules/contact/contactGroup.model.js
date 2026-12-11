const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const contactGroupSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: true },
    name: { type: String, required: true, trim: true },
  },
  {
    timestamps: true,
  }
);

contactGroupSchema.plugin(toJSON);
contactGroupSchema.plugin(paginate);
contactGroupSchema.plugin(autoPopulate);
contactGroupSchema.plugin(mongooseDelete, {
  deletedAt: true,
});

contactGroupSchema.pre('find', function () {
  this.where({ deleted: false });
});

contactGroupSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

contactGroupSchema.pre('findById', function () {
  this.where({ deleted: false });
});

contactGroupSchema.index({ site: 1, name: 1 }, { unique: true });

const ContactGroup = mongoose.model('ContactGroup', contactGroupSchema);

module.exports = { ContactGroup, contactGroupSchema };
