const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const accessRoleValidation = require('../../validations/accessRole.validation');
const menuAccess = require('../../middlewares/menuAccess');
const { ACCESS_ROLES, ACCESS_METHOD } = require('../../constant/roles');
const { accessRoleController } = require('../../controllers');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(ACCESS_ROLES.SETTING, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(ACCESS_ROLES.SETTING, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(ACCESS_ROLES.SETTING, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(ACCESS_ROLES.SETTING, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router
  .route('/') //
  .post(
    accessMiddleware(validate(accessRoleValidation.createAdditionalRole), accessRoleController.createAdditionalAccessRoles)
      .create
  )
  .get(accessMiddleware(validate(accessRoleValidation.getAccessRoles), accessRoleController.getAccessRoles).read);

router
  .route('/:id')
  .put(
    accessMiddleware(validate(accessRoleValidation.updateAdditionalRole), accessRoleController.updateAdditionalAccessRoles)
      .update
  );

module.exports = router;
