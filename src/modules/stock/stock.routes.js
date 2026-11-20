const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./stock.controller');
const validation = require('./stock.validations');

const router = express.Router();

// Mutasi Stok page: read only
const readStock = [auth(), menuAccess(MENU.STOCK_CARD, ACCESS_METHOD.READ)];
// Pindah barang: create, read, void (delete)
const readTransfer = [auth(), menuAccess(MENU.STOCK_TRANSFER, ACCESS_METHOD.READ)];
const createTransfer = [auth(), menuAccess(MENU.STOCK_TRANSFER, ACCESS_METHOD.CREATE)];
const voidTransfer = [auth(), menuAccess(MENU.STOCK_TRANSFER, ACCESS_METHOD.DELETE)];

router.get('/balances', ...readStock, validate(validation.getBalances), controller.getBalances);
router.get('/movements', ...readStock, validate(validation.getMovements), controller.getMovements);
router.get('/export', ...readStock, validate(validation.exportMovements), controller.exportStock);

router.get('/transfers/available', ...readTransfer, validate(validation.getAvailableStock), controller.getAvailableStock);
router
  .route('/transfers')
  .post(...createTransfer, validate(validation.createTransfer), controller.createTransfer)
  .get(...readTransfer, validate(validation.getTransfers), controller.getTransfers);
router.get('/transfers/:transferId', ...readTransfer, validate(validation.getTransfer), controller.getTransfer);
router.post('/transfers/:transferId/void', ...voidTransfer, validate(validation.voidTransfer), controller.voidTransfer);

module.exports = router;
