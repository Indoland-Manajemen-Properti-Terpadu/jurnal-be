const { AccessRole } = require('./accessRole.model');
const { MenuAccessRolePermission } = require('./menuAccessRolePermission.model');
const { Menu } = require('./menu.model');
const { UserAccessRole } = require('./userAccessRole.model');
const { idMap } = require('$/utils/arrayMap');

module.exports = {
  AccessRole,
  Menu,
  MenuAccessRolePermission,
  UserAccessRole,
};

(async () => {
  //
})();
