const mongoose = require('mongoose');
const { toJSON } = require('./plugins');
const { accessRoleSchema } = require('./accessRole.model');

const schemaKey = 'UserAccessRole';

const userAccessRoleSchema = mongoose.Schema(
  {
    accessRole: [accessRoleSchema],
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
userAccessRoleSchema.plugin(toJSON);

/**
 * @typedef UserAccessRole
 */
const UserAccessRole = mongoose.model(schemaKey, userAccessRoleSchema);

module.exports = { UserAccessRole, userAccessRoleSchema };
