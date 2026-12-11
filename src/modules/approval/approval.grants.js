/**
 * Add the rights that approval rules give to roles (`ApprovalGrant`) to the merged permissions of a user. Pure.
 * Only `read` and `update` can be added, and only where the grant says so: a grant never lowers a right and
 * never touches `create` or `delete`.
 * @param {Array<{menu: {menuId: string}, create: boolean, read: boolean, update: boolean, delete: boolean}>} permissions
 * @param {Array<{menuId: string, read?: boolean, update?: boolean}>} grants - of the roles the user holds
 * @param {Map<string, Object>} menuOf - menu documents by `menuId`
 * @returns {Array} new permissions (the input is not changed)
 */
const mergeApprovalGrants = (permissions, grants, menuOf) => {
  const merged = new Map(permissions.map((p) => [p.menu && p.menu.menuId, { ...p }]));

  grants.forEach((grant) => {
    if (!grant.read && !grant.update) return;
    const current = merged.get(grant.menuId);
    if (current) {
      current.read = !!current.read || !!grant.read;
      current.update = !!current.update || !!grant.update;
      return;
    }
    const menu = menuOf.get(grant.menuId);
    // a menu that is not in the catalog cannot be granted
    if (!menu) return;
    merged.set(grant.menuId, { menu, create: false, read: !!grant.read, update: !!grant.update, delete: false });
  });

  return [...merged.values()];
};

module.exports = { mergeApprovalGrants };
