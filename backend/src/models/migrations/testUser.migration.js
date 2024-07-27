const { Menu } = require('../index');

const data = [
  { email: 'superadmin@proapps.id', role: 'superadmin' },
  { email: 'superadmin@parkroyale.id', role: 'admin' },
];

const migrate = async () => {
  await Menu.deleteMany({ menuId: { $in: data.map((d) => d.menuId) } });
  await Menu.create(data);
};

module.exports = { migrate, data };
