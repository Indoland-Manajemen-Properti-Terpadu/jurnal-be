const express = require('express');
const auth = require('../../middlewares/auth');
const { productController } = require('../../controllers');

const router = express.Router();

router.route('/').get(auth(), productController.getProducts);

router.route('/:productId').get(productController.getProductById).patch(auth(), productController.updateProduct);

module.exports = router;
