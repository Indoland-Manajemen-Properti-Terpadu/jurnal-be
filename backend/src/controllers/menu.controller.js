const catchAsync = require('../utils/catchAsync');
const { menuService } = require('../services');

const getMenus = catchAsync(async (req, res) => {
  const menus = await menuService.getMenusByParent();
  res.send(menus);
});

module.exports = {
  getMenus,
};
