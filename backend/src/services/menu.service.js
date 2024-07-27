const { Menu } = require('../models');

const getMenus = async (filter = undefined) => {
  return Menu.find(filter).exec();
};

const getMenusByParent = async () => {
  return Menu.getMenusByParent();
};

module.exports = {
  getMenus,
  getMenusByParent,
};
