const mongoose = require('mongoose');
const { toJSON, autoPopulate } = require('./plugins');

const { String } = mongoose.Schema.Types;

const accessRoleSchema = mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    accessRoleMenu: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'AccessRoleMenu',
        autoPopulate: true,
      },
    ],
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
accessRoleSchema.plugin(toJSON);
accessRoleSchema.plugin(autoPopulate);

/**
 * @typedef AccessRole
 */
const AccessRole = mongoose.model('AccessRole', accessRoleSchema);

module.exports = { AccessRole, accessRoleSchema };
