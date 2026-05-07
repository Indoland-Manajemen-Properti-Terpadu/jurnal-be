const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const tagSchema = mongoose.Schema(
  {
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, autopopulate: false },
    name: { type: String, required: true, trim: true },
    color: { type: String, trim: true, default: '#3B82F6' },
  },
  {
    timestamps: true,
  }
);

tagSchema.plugin(toJSON);
tagSchema.plugin(paginate);
tagSchema.plugin(autoPopulate);
tagSchema.plugin(mongooseDelete, { deletedAt: true });

tagSchema.pre('find', function () {
  this.where({ deleted: false });
});

tagSchema.pre('findOne', function () {
  this.where({ deleted: false });
});

tagSchema.pre('findById', function () {
  this.where({ deleted: false });
});

const Tag = mongoose.model('Tag', tagSchema);

module.exports = { Tag, tagSchema };
