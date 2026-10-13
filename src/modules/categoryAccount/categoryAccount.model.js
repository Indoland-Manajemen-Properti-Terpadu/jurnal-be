const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate, mongooseDelete } = require('../../models/plugins');

const categoryAccountSchema = mongoose.Schema(
  {
    categoryID: {
      type: String,
      required: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    isDebit: {
      type: Boolean,
      required: true,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
categoryAccountSchema.plugin(toJSON);
categoryAccountSchema.plugin(paginate);
categoryAccountSchema.plugin(autoPopulate);
categoryAccountSchema.plugin(mongooseDelete, {
  deletedAt: true,
});

/**
 * @typedef CategoryAccount
 */

const CategoryAccount = mongoose.model('CategoryAccount', categoryAccountSchema);

module.exports = { CategoryAccount, categoryAccountSchema };
