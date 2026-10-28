const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const accessRoleValidation = require('../../validations/accessRole.validation');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { accessRoleController } = require('../../controllers');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.SETTING, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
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
  .get(accessMiddleware(validate(accessRoleValidation.getAccessRoleDetail), accessRoleController.getAccessRoleDetail).read)
  .patch(
    accessMiddleware(validate(accessRoleValidation.updateAdditionalRole), accessRoleController.updateAdditionalAccessRoles)
      .update
  )
  .delete(accessMiddleware(validate(accessRoleValidation.deleteAccessRole), accessRoleController.deleteAccessRole).delete);

module.exports = router;
