const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const siteManager = require('../../middlewares/siteManager');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const siteValidation = require('../../validations/site.validation');
const siteController = require('../../controllers/site.controller');

const router = express.Router();

// admin-facing site management; `/v1/site` stays reserved for the external app (API token)
const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), siteManager, menuAccess(MENU.SETTING_SITE, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), siteManager, menuAccess(MENU.SETTING_SITE, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), siteManager, menuAccess(MENU.SETTING_SITE, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
});

router
  .route('/')
  .get(accessMiddleware(validate(siteValidation.getSites), siteController.getSites).read)
  .post(accessMiddleware(validate(siteValidation.createManagedSite), siteController.createManagedSite).create);

router
  .route('/:siteId')
  .get(accessMiddleware(validate(siteValidation.getSite), siteController.getSiteById).read)
  .put(accessMiddleware(validate(siteValidation.updateSite), siteController.updateSite).update);

module.exports = router;
