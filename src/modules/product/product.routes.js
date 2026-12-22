const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { upload } = require('../../utils/multer');
const productController = require('./product.controller');
const productValidation = require('./product.validations');
const importController = require('../productImport/productImport.controller')('PRODUCT');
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
    accessMiddleware(upload.single('image'), validate(productValidation.createProduct), productController.createProduct)
      .create
  )
  .get(accessMiddleware(validate(productValidation.getProducts), productController.getProducts).read);

// Account options for the product form (must stay above /:productId)
router
  .route('/accounts')
  .get(accessMiddleware(validate(productValidation.getProductAccounts), productController.getProductAccounts).read);

// Stock of one product per warehouse, for the product screen: whoever may see products, warehouses or stock
router.get(
  '/:productId/stock',
  auth(),
  menuAccess.any([MENU.PRODUCT, MENU.STOCK, MENU.STOCK_CARD], ACCESS_METHOD.READ),
  validate(productValidation.getProductStock),
  productController.getProductStock
);

router
  .route('/:productId')
  .get(accessMiddleware(validate(productValidation.getProductDetail), productController.getProductDetail).read)
  .put(
    accessMiddleware(upload.single('image'), validate(productValidation.updateProduct), productController.updateProduct)
      .update
  )
  .delete(accessMiddleware(validate(productValidation.deleteProduct), productController.deleteProduct).delete);

module.exports = router;
