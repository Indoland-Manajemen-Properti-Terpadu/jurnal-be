const mongoose = require('mongoose');
const { toJSON, autoPopulate } = require('./plugins');
const { menuAccessRolePermissionSchema } = require('./menuAccessRolePermission.model');

const schemaKey = 'AccessRole';

const accessRoleSchema = mongoose.Schema(
  {
    name: {
      type: mongoose.Schema.Types.String,
      required: true,
      trim: true,
    },
    site: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Site',
      autopopulate: true,
    },
    menuAccessRolePermission: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'MenuAccessRolePermission',
        autopopulate: true,
      },
    ],
    isDefault: {
      type: mongoose.Schema.Types.Boolean,
      required: true,
      default: false,
    },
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
const AccessRole = mongoose.model(schemaKey, accessRoleSchema);

module.exports = { AccessRole, accessRoleSchema };
