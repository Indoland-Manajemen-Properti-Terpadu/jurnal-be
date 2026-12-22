const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const productCategoryController = require('./productCategory.controller');
const productCategoryValidation = require('./productCategory.validations');
const { upload } = require('../../utils/multer');
const importController = require('../productImport/productImport.controller')('PRODUCT_CATEGORY');
const importValidation = require('../productImport/productImport.validations');

const router = express.Router();

const accessMiddleware = (...additionalMiddlewares) => ({
  create: [auth(), menuAccess(MENU.PRODUCT, ACCESS_METHOD.CREATE), ...additionalMiddlewares],
  read: [auth(), menuAccess(MENU.PRODUCT, ACCESS_METHOD.READ), ...additionalMiddlewares],
  update: [auth(), menuAccess(MENU.PRODUCT, ACCESS_METHOD.UPDATE), ...additionalMiddlewares],
  delete: [auth(), menuAccess(MENU.PRODUCT, ACCESS_METHOD.DELETE), ...additionalMiddlewares],
});

router.route('/import/template').get(accessMiddleware(importController.template).read);
router
  .route('/import')
  .post(
    accessMiddleware(
      upload.single('file'),
      importValidation.validateUpload(importValidation.preview),
      importController.preview
    ).create
  );
router
  .route('/commit/import')
  .post(
    accessMiddleware(
      upload.single('file'),
      importValidation.validateUpload(importValidation.commit),
      importController.commit
    ).create
  );

router
  .route('/')
  .post(
    accessMiddleware(
      validate(productCategoryValidation.createProductCategory),
      productCategoryController.createProductCategory
    ).create
  )
  .get(
    accessMiddleware(
      validate(productCategoryValidation.getProductCategories),
      productCategoryController.getProductCategories
    ).read
  );

router
  .route('/:productCategoryId')
  .get(
    accessMiddleware(
      validate(productCategoryValidation.getProductCategoryDetail),
      productCategoryController.getProductCategoryDetail
    ).read
  )
  .put(
    accessMiddleware(
      validate(productCategoryValidation.updateProductCategory),
      productCategoryController.updateProductCategory
    ).update
  )
  .delete(
    accessMiddleware(
      validate(productCategoryValidation.deleteProductCategory),
      productCategoryController.deleteProductCategory
    ).delete
  );

module.exports = router;
