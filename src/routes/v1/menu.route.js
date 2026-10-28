const express = require('express');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { menuController } = require('../../controllers');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  read: [auth(), menuAccess(MENU.SETTING_ROLE, ACCESS_METHOD.READ), ...additionalMiddlewares],
});

router
  .route('/') //
  .get(accessMiddleware(menuController.getMenus).read);

module.exports = router;
