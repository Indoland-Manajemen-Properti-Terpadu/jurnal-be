const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { hideStockValues } = require('../stock/stock.values.guard');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./warehouse.controller');
const validation = require('./warehouse.validations');
const { upload } = require('../../utils/multer');
const importController = require('../productImport/productImport.controller')('WAREHOUSE');
const importValidation = require('../productImport/productImport.validations');

const router = express.Router();
// a role without Nilai Persediaan (STOCK_VALUE) gets these answers without any money field
router.use(hideStockValues);

const read = [auth(), menuAccess(MENU.STOCK, ACCESS_METHOD.READ)];
const create = [auth(), menuAccess(MENU.STOCK, ACCESS_METHOD.CREATE)];
const update = [auth(), menuAccess(MENU.STOCK, ACCESS_METHOD.UPDATE)];
const remove = [auth(), menuAccess(MENU.STOCK, ACCESS_METHOD.DELETE)];
// the warehouse picker of a purchase request (FPPBJ): requesters usually have no access to Stok
const options = [auth(), menuAccess.any([MENU.STOCK, MENU.PURCHASE_FPPBJ], ACCESS_METHOD.READ)];

router
  .route('/')
  .post(...create, validate(validation.createWarehouse), controller.createWarehouse)
  .get(...read, validate(validation.getWarehouses), controller.getWarehouses);

// before `/:warehouseId`, so "options" is not read as an id
router.get('/import/template', ...read, importController.template);
router.post(
  '/import',
  ...create,
  upload.single('file'),
  importValidation.validateUpload(importValidation.preview),
  importController.preview
);
router.post(
  '/commit/import',
  ...create,
  upload.single('file'),
  importValidation.validateUpload(importValidation.commit),
  importController.commit
);

router.get('/options', ...options, controller.getWarehouseOptions);
router.get('/pic-options', ...read, controller.getPicOptions);

router
  .route('/:warehouseId')
  .get(...read, validate(validation.getWarehouse), controller.getWarehouse)
  .put(...update, validate(validation.updateWarehouse), controller.updateWarehouse)
  .delete(...remove, validate(validation.deleteWarehouse), controller.deleteWarehouse);

router.get('/:warehouseId/stock', ...read, validate(validation.getWarehouseStock), controller.getWarehouseStock);
router.get('/:warehouseId/audit-log', ...read, validate(validation.getAuditLog), controller.getAuditLog);
router.put('/:warehouseId/min-stock', ...update, validate(validation.setMinStock), controller.setMinStock);
router.patch('/:warehouseId/default', ...update, validate(validation.setDefaultWarehouse), controller.setDefaultWarehouse);
router.patch('/:warehouseId/status', ...update, validate(validation.setWarehouseStatus), controller.setWarehouseStatus);

module.exports = router;
