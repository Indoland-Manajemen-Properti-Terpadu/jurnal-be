// THIS FILE BECOME USELESS

/**
 * @param {T} role
 * @returns {T}
 */
const makeRole = (role) => {
  return {
    ...role,
    get all() {
      return Object.entries(role)
        .filter(([key]) => key !== 'all')
        .map(([, value]) => value);
    },
  };
};

const kindRoles = {
  // users: makeRole({
  //   getUsers: 'GET_USERS',
  //   manageUsers: 'MANAGE_USERS',
  // }),
  // sites: makeRole({
  //   manageSites: 'MANAGE_SITES',
  // }),
};

const allRoles = {
  user: [],
  admin: [],
  superadmin: [],
};

const roles = Object.keys(allRoles);
const roleRights = new Map(Object.entries(allRoles));

module.exports = {
  kindRoles,
  roles,
  roleRights,
};
