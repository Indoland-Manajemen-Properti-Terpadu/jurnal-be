const mongoose = require('mongoose');
const { toJSON, autoPopulate } = require('./plugins');

const schemaKey = 'MenuAccessRolePermission';

const menuAccessRolePermissionSchema = mongoose.Schema(
  {
    menu: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Menu',
      autopopulate: true,
    },
    create: {
      type: mongoose.Schema.Types.Boolean,
      required: true,
      default: false,
    },
    read: {
      type: mongoose.Schema.Types.Boolean,
      required: true,
      default: false,
    },
    update: {
      type: mongoose.Schema.Types.Boolean,
      required: true,
      default: false,
    },
    delete: {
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
menuAccessRolePermissionSchema.plugin(toJSON);
menuAccessRolePermissionSchema.plugin(autoPopulate);

/**
 * @typedef MenuAccessRolePermission
 */
const MenuAccessRolePermission = mongoose.model(schemaKey, menuAccessRolePermissionSchema);

module.exports = { MenuAccessRolePermission, menuAccessRolePermissionSchema };
