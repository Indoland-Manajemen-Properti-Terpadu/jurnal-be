const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./stock.controller');
const { hideStockValues } = require('./stock.values.guard');
const validation = require('./stock.validations');

const opening = require('./opening.controller');
const { upload } = require('../../utils/multer');

const router = express.Router();
const readOpening = [auth(), menuAccess(MENU.STOCK_OPENING, ACCESS_METHOD.READ)];
const createOpening = [auth(), menuAccess(MENU.STOCK_OPENING, ACCESS_METHOD.CREATE)];
const decideOpening = [auth(), menuAccess(MENU.STOCK_OPENING_APPROVAL, ACCESS_METHOD.UPDATE)];
const deleteOpening = [auth(), menuAccess(MENU.STOCK_OPENING, ACCESS_METHOD.DELETE)];
router.get('/openings', ...readOpening, opening.list);
router.get('/openings/options', ...readOpening, opening.options);
router.get('/openings/import/template', ...readOpening, opening.template);
router.post('/openings/import', ...createOpening, upload.single('file'), opening.preview);
router.post('/openings/commit/import', ...createOpening, upload.single('file'), opening.commit);
router.post('/openings', ...createOpening, opening.submit);
router.patch('/openings/:id/approve', ...decideOpening, opening.action('approve'));
router.patch('/openings/:id/reject', ...decideOpening, opening.action('reject'));
router.patch('/openings/:id/withdraw', ...deleteOpening, opening.action('withdraw'));
router.patch('/openings/:id/cancel', ...deleteOpening, opening.action('cancel'));

// Mutasi Stok page: read only
// the answers of these routes lose their money fields for a role without Nilai Persediaan (STOCK_VALUE)
const readStock = [auth(), menuAccess(MENU.STOCK_CARD, ACCESS_METHOD.READ), hideStockValues];
// Pindah barang: create, read, void (delete)
const readTransfer = [
  auth(),
  menuAccess.any([MENU.STOCK_TRANSFER, MENU.STOCK_TRANSFER_APPROVAL], ACCESS_METHOD.READ),
  hideStockValues,
];
// approving or rejecting: who may is set in Settings > Alur Persetujuan (it grants this menu to the chosen roles)
const decideTransfer = [auth(), menuAccess(MENU.STOCK_TRANSFER_APPROVAL, ACCESS_METHOD.UPDATE), hideStockValues];
const createTransfer = [auth(), menuAccess(MENU.STOCK_TRANSFER, ACCESS_METHOD.CREATE), hideStockValues];
const voidTransfer = [auth(), menuAccess(MENU.STOCK_TRANSFER, ACCESS_METHOD.DELETE), hideStockValues];

router.get('/balances', ...readStock, validate(validation.getBalances), controller.getBalances);
router.get('/movements', ...readStock, validate(validation.getMovements), controller.getMovements);
router.get('/card', ...readStock, validate(validation.getStockCard), controller.getStockCard);
router.get('/export', ...readStock, validate(validation.exportMovements), controller.exportStock);

router.get('/transfers/available', ...readTransfer, validate(validation.getAvailableStock), controller.getAvailableStock);
router
  .route('/transfers')
  .post(...createTransfer, validate(validation.createTransfer), controller.createTransfer)
  .get(...readTransfer, validate(validation.getTransfers), controller.getTransfers);
router.get('/transfers/:transferId', ...readTransfer, validate(validation.getTransfer), controller.getTransfer);
router.post(
  '/transfers/:transferId/approve',
  ...decideTransfer,
  validate(validation.approveTransfer),
  controller.approveTransfer
);
router.post(
  '/transfers/:transferId/reject',
  ...decideTransfer,
  validate(validation.rejectTransfer),
  controller.rejectTransfer
);
router.post('/transfers/:transferId/void', ...voidTransfer, validate(validation.voidTransfer), controller.voidTransfer);

// Stok Opname (rights: count = JP-STOCK-OPN, review = JP-STOCK-OPN-REV, approve = JP-STOCK-OPN-APR)
const opname = require('./stockOpname.controller');

const OPNAME_MENUS = [MENU.STOCK_OPNAME, MENU.STOCK_OPNAME_REVIEW, MENU.STOCK_OPNAME_APPROVAL];
const readOpname = [auth(), menuAccess.any(OPNAME_MENUS, ACCESS_METHOD.READ)];
const readValues = [auth(), menuAccess.any([MENU.STOCK_OPNAME_REVIEW, MENU.STOCK_OPNAME_APPROVAL], ACCESS_METHOD.READ)];
const createOpname = [auth(), menuAccess(MENU.STOCK_OPNAME, ACCESS_METHOD.CREATE)];
const deleteOpname = [auth(), menuAccess(MENU.STOCK_OPNAME, ACCESS_METHOD.DELETE)];
const countOpname = [auth(), menuAccess(MENU.STOCK_OPNAME, ACCESS_METHOD.UPDATE)];
const reviewOpname = [auth(), menuAccess(MENU.STOCK_OPNAME_REVIEW, ACCESS_METHOD.UPDATE)];
const cancelOpname = [auth(), menuAccess(MENU.STOCK_OPNAME_REVIEW, ACCESS_METHOD.DELETE)];
const approveOpname = [auth(), menuAccess(MENU.STOCK_OPNAME_APPROVAL, ACCESS_METHOD.UPDATE)];
const opnameValidation = require('./stockOpname.validations');

router
  .route('/opnames')
  .post(...createOpname, validate(opnameValidation.createOpname), opname.createOpname)
  .get(...readOpname, validate(opnameValidation.getOpnames), opname.getOpnames);
// before `/opnames/:opnameId`, so "running" is not read as an id
router.get('/opnames/running', ...readOpname, validate(opnameValidation.getRunning), opname.getRunning);
router
  .route('/opnames/:opnameId')
  .get(...readOpname, validate(opnameValidation.getOpname), opname.getOpname)
  .put(...countOpname, validate(opnameValidation.updateOpname), opname.updateOpname)
  .delete(...deleteOpname, validate(opnameValidation.deleteOpname), opname.deleteOpname);
router.post('/opnames/:opnameId/start', ...createOpname, validate(opnameValidation.opnameAction), opname.startOpname);
router.post('/opnames/:opnameId/submit', ...reviewOpname, validate(opnameValidation.opnameAction), opname.submitOpname);
router.post('/opnames/:opnameId/approve', ...approveOpname, validate(opnameValidation.approveOpname), opname.approveOpname);
router.post('/opnames/:opnameId/reject', ...approveOpname, validate(opnameValidation.rejectOpname), opname.rejectOpname);
router.post('/opnames/:opnameId/cancel', ...cancelOpname, validate(opnameValidation.cancelOpname), opname.cancelOpname);
// berita acara (PDF): shows the books and values, so only reviewers and approvers
router.get('/opnames/:opnameId/print', ...readValues, validate(opnameValidation.getOpname), opname.printOpnameReport);
router.get(
  '/opnames/:opnameId/journal-preview',
  ...readValues,
  validate(opnameValidation.getOpname),
  opname.getJournalPreview
);

// Settings > Persediaan > Akun selisih opname: /v1/settings/opname-accounts (mounted in routes/v1)
const settingsRouter = express.Router();
settingsRouter
  .route('/')
  .get(auth(), menuAccess(MENU.STOCK, ACCESS_METHOD.READ), opname.getReasonAccounts)
  .put(
    auth(),
    menuAccess(MENU.STOCK, ACCESS_METHOD.UPDATE),
    validate(opnameValidation.setReasonAccounts),
    opname.setReasonAccounts
  );

module.exports = router;
module.exports.opnameAccountsRouter = settingsRouter;
