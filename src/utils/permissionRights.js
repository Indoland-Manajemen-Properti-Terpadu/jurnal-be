const { ACCESS_ROLE_DEFAULT } = require('../constant/roles');

const RIGHTS = ['create', 'read', 'update', 'delete'];

/**
 * Super Admin (default role), legacy `superadmin` users and the API token may grant any right.
 * @param {Object} [actor] - `req.user`
 * @returns {boolean}
 */
const isUnrestricted = (actor = {}) =>
  actor.role === 'superadmin' ||
  !!actor.isApiToken ||
  (actor.accessRole || []).some((r) => r && r.isDefault && r.name === ACCESS_ROLE_DEFAULT.SUPERADMIN);

/**
 * Rights an actor holds per menu, from the merged permissions of all their roles.
 * @returns {Object<string, Object<string, boolean>>} `{ [menuId]: { create, read, update, delete } }`
 */
const rightsOf = (actor = {}) =>
  (actor.mergedPermissions || []).reduce((acc, p) => {
    if (p && p.menu) acc[p.menu.menuId] = { create: !!p.create, read: !!p.read, update: !!p.update, delete: !!p.delete };
    return acc;
  }, {});

/**
 * Normalize permission lists to `[{ menuId, create, read, update, delete }]`. Accepts request
 * input (`{ menuId }`) and populated permissions (`{ menu: { menuId } }`).
 */
const normalize = (permissions = []) =>
  permissions
    .map((p) => ({ menuId: p?.menu?.menuId || p?.menuId, ...RIGHTS.reduce((r, k) => ({ ...r, [k]: !!p?.[k] }), {}) }))
    .filter((p) => p.menuId);

/**
 * Rights in `requested` that the actor does not hold, ignoring rights `alreadyGranted` holds
 * (so re-saving a role does not count its existing rights as new grants).
 * @returns {Array<string>} e.g. `['JP-SALES:delete']`
 */
const findExceedingRights = (requested, actor, alreadyGranted = []) => {
  if (isUnrestricted(actor)) return [];
  const held = rightsOf(actor);
  const existing = normalize(alreadyGranted).reduce((acc, p) => ({ ...acc, [p.menuId]: p }), {});
  return normalize(requested).flatMap((p) =>
    RIGHTS.filter((right) => p[right] && !held[p.menuId]?.[right] && !existing[p.menuId]?.[right]).map(
      (right) => `${p.menuId}:${right}`
    )
  );
};

module.exports = { RIGHTS, isUnrestricted, rightsOf, normalize, findExceedingRights };
