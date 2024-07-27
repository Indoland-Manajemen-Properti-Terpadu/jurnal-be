const { Menu } = require('../models');

const getMenus = async () => {
  return Menu.find().exec();
};

const getMenusByParent = async () => {
  return Menu.getMenusByParent();
};

module.exports = {
  getMenus,
  getMenusByParent,
};
