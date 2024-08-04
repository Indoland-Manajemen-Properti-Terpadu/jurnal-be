/* eslint-disable no-unused-vars */
const { User, Site, AccessRole, Menu, MenuAccessRolePermission } = require('../index');
const { b64e } = require('../../utils/b64');
const { idMap } = require('../../utils/arrayMap');

const migrate = async () => {
  /**
   * add dummy: {@link Site} `Park Royale`
   */
  let siteId;
  const siteAccessKey = b64e('testKey'); // DONOTEDIT
  const site = { name: 'Park Royale', accessKey: siteAccessKey };
  const siteF = await Site.findOne({ accessKey: site.accessKey });
  if (!siteF) {
    const newSite = await Site.create(site);
    siteId = newSite.id;
    // console.log(`Creating Data \`Site\` => \`${siteId}\``);
  } else {
    const siteFU = await Site.findByIdAndUpdate(siteF.id, site);
    siteId = siteFU.id;
    // console.log(`Editing Data \`Site\` => \`${siteId}\``);
  }
  // /**
  //  * add dummy: {@link User} `superadmin` and `admin`
  //  */
  // let userIds;
  // const userDefaultParams = {
  //   password: 'password123',
  //   site: siteId,
  //   isEmailVerified: true,
  // };
  // const userSuperadmin = {
  //   email: 'test.superadmin@mail.com',
  //   role: 'superadmin',
  //   name: 'Superadmin',
  //   ...userDefaultParams,
  // };
  // const userAdminUltimate = {
  //   email: 'test.admin.ultimate@mail.com',
  //   role: 'admin',
  //   name: 'Admin',
  //   ...userDefaultParams,
  //   accessRole: [(await AccessRole.findOne({ name: accessRoleName[0] })).id],
  // };
  // const userAdminBasic = {
  //   email: 'test.admin.basic@mail.com',
  //   role: 'admin',
  //   name: 'Admin',
  //   ...userDefaultParams,
  //   accessRole: [
  //     (await AccessRole.findOne({ name: accessRoleName[1] })).id,
  //     (await AccessRole.findOne({ name: accessRoleName[2] })).id,
  //   ],
  // };
  // const userAdminViewer = {
  //   email: 'test.admin.viewer@mail.com',
  //   role: 'admin',
  //   name: 'Admin',
  //   ...userDefaultParams,
  //   accessRole: [(await AccessRole.findOne({ name: accessRoleName[2] })).id],
  // };
  // const userAdminDull = {
  //   email: 'test.admin.dull@mail.com',
  //   role: 'admin',
  //   name: 'Admin',
  //   ...userDefaultParams,
  //   accessRole: [(await AccessRole.findOne({ name: accessRoleName[3] })).id],
  // };
  // await User.deleteMany({});
  // const newUser = await User.create([userSuperadmin, userAdminUltimate, userAdminBasic, userAdminViewer, userAdminDull]);
  // userIds = newUser.map(idMap);
  // console.log(`Creating Data \`User\` => \`${userIds}\``);
};

module.exports = migrate;
