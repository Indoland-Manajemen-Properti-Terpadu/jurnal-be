const express = require('express');
const httpStatus = require('http-status');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const ApiError = require('../../utils/ApiError');
const { upload } = require('../../utils/multer');
const controller = require('./companyProfile.controller');
const validation = require('./companyProfile.validations');

const router = express.Router();

const read = [auth(), menuAccess(MENU.SETTING_COMPANY, ACCESS_METHOD.READ)];
const update = [auth(), menuAccess(MENU.SETTING_COMPANY, ACCESS_METHOD.UPDATE)];

/** One image in the field `logo`; the type and size are checked by the service (1MB, png/jpg/webp). */
const uploadLogoFile = (req, res, next) => {
  upload.single('logo')(req, res, (err) => {
    if (!err) return next();
    if (err.field) return next(new ApiError(httpStatus.BAD_REQUEST, `Field "${err.field}" tidak dikenali. Gunakan "logo".`));
    return next(new ApiError(httpStatus.BAD_REQUEST, err.message));
  });
};

router
  .route('/')
  .get(...read, controller.getCompanyProfile)
  .put(...update, validate(validation.updateCompanyProfile), controller.updateCompanyProfile);

router.post('/logo', ...update, uploadLogoFile, controller.uploadLogo);

module.exports = router;
