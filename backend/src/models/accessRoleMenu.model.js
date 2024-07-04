const mongoose = require('mongoose');
const { toJSON, autoPopulate } = require('./plugins');

const { Types } = mongoose.Schema;

const accessRoleMenuSchema = mongoose.Schema(
  {
    accessRole: {
      type: Types.ObjectId,
      ref: 'AccessRole',
      required: true,
      autoPopulate: true,
    },
    menu: {
      type: Types.ObjectId,
      ref: 'Menu',
      required: true,
      autoPopulate: true,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
accessRoleMenuSchema.plugin(toJSON);
accessRoleMenuSchema.plugin(autoPopulate);

/**
 * @typedef AccessRoleMenu
 */
const AccessRoleMenu = mongoose.model('AccessRoleMenu', accessRoleMenuSchema);

module.exports = { AccessRoleMenu, accessRoleMenuSchema };
