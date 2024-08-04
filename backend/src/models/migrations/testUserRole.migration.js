/* eslint-disable no-await-in-loop */
/* eslint-disable no-restricted-syntax */
/* eslint-disable no-unused-vars */
/* eslint-disable no-console */
const config = require('../../config/config');
const { ACCESS_ROLE_DEFAULT } = require('../../constant/roles');
const { TEST_USER, TEST_SITES } = require('../../constant/users');
const { fieldMap } = require('../../utils/arrayMap');
const { b64e } = require('../../utils/b64');
const { User, AccessRole, Site } = require('../index');

const dataUsers = [
  {
    email: TEST_USER.PROAPPS.SUPERADMIN,
    role: 'superadmin',
    name: 'SUPERADMIN',
    password: 'password123',
    siteName: TEST_SITES.PROAPPS,
    isEmailVerified: true,
  }, // role based
  {
    email: TEST_USER.PROAPPS.TEST_SUPERADMIN,
    role: 'admin',
    name: 'TEST SUPERADMIN',
    password: 'password123',
    siteName: TEST_SITES.PROAPPS,
    isEmailVerified: true,
  }, // access role based
  {
    email: TEST_USER.PROAPPS.TEST_ADMIN,
    role: 'admin',
    name: 'TEST ADMIN',
    password: 'password123',
    siteName: TEST_SITES.PROAPPS,
    isEmailVerified: true,
  }, // access role based
  {
    email: TEST_USER.PARK_ROYAL.SUPERADMIN,
    role: 'admin',
    name: 'TEST ADMIN PARK ROYAL',
    password: 'password123',
    siteName: TEST_SITES.PARK_ROYAL,
    isEmailVerified: true,
  }, // access role based
];

const dataAccessRole = [
  // 0 -
  [],
  // 1 -
  [ACCESS_ROLE_DEFAULT.SUPERADMIN],
  // 2 -
  [ACCESS_ROLE_DEFAULT.ADMIN],
  // 3 -
  [ACCESS_ROLE_DEFAULT.SUPERADMIN],
];

const migrate = async () => {
  console.log('Start migration `test_users`');
  try {
    // ------------------------------------------------------------------
    if (dataUsers.length !== dataAccessRole.length) {
      throw new Error('`dataUsers` and `dataAccessRole` not synced');
    }
    // ------------------------------------------------------------------
    // Update or insert documents based on the provided data
    // ------------------------------------------------------------------
    let i = 0;
    // ------------------------------------------------------------------
    for (const dtUser of dataUsers) {
      const f = { email: dtUser.email };
      const eUser = await User.findOne(f);
      // ------------------------------------------------------------------
      const fAccessRole = { name: { $in: dataAccessRole[i] } };
      const eAccessRole = await AccessRole.find(fAccessRole);
      // ------------------------------------------------------------------
      const fSite = { name: dtUser.siteName };
      const eSite = await Site.findOne(fSite);
      let nSite;
      if (!eSite) {
        nSite = await Site.create({ ...fSite, accessKey: b64e(dtUser.siteName) });
      }
      // ------------------------------------------------------------------
      if (eUser) {
        dtUser.accessRole = eAccessRole.map(fieldMap('id'));
        dtUser.site = eSite || nSite;
        await User.updateOne(f, dtUser);
        if (config.migration.log) console.log('Update user:', eUser.email);
      } else {
        const nUser = new User(dtUser);
        nUser.accessRole = eAccessRole.map(fieldMap('id'));
        nUser.site = eSite || nSite;
        await nUser.save();
        if (config.migration.log) console.log('New user:', nUser.email);
      }
      i += 1;
    }
  } catch (e) {
    if (config.migration.log) console.error('Error migrating `menu`:', e);
  }

  console.log('End migration `test_users`');
};

module.exports = { migrate, dataUsers, dataAccessRole };
