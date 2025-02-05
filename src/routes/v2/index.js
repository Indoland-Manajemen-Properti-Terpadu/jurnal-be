const express = require('express');

const AccountModuleV2 = require('../../modules/account-v2');
const ContactModule = require('../../modules/contact');

const router = express.Router();

const defaultRoutes = [
  {
    path: '/accounts',
    route: AccountModuleV2.routes,
  },
  {
    path: '/contact',
    route: ContactModule.routes,
  },
];

defaultRoutes.forEach((route) => {
  router.use(route.path, route.route);
});

module.exports = router;
