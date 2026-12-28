const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const { uploadAttachments } = require('../purchase/purchase.common');
const controller = require('./purchaseRequest.controller');
const validation = require('./purchaseRequest.validations');
const importController = require('./purchaseRequest.import.controller');
const importValidation = require('../productImport/productImport.validations');

const router = express.Router();

// requesters see their own requests; verifiers, procurement and its approvers see every request (in the service)
const read = [
  auth(),
  menuAccess.any(
    [MENU.PURCHASE_FPPBJ, MENU.PURCHASE_FPPBJ_VERIFY, MENU.PURCHASE, MENU.PURCHASE_APPROVAL_PROC],
    ACCESS_METHOD.READ
  ),
];
const create = [auth(), menuAccess(MENU.PURCHASE_FPPBJ, ACCESS_METHOD.CREATE)];
// the requester's own request (checked in the service)
const update = [auth(), menuAccess(MENU.PURCHASE_FPPBJ, ACCESS_METHOD.UPDATE)];
// the requester cancels their own request, a verifier any request (checked in the service)
const cancel = [auth(), menuAccess.any([MENU.PURCHASE_FPPBJ, MENU.PURCHASE_FPPBJ_VERIFY], ACCESS_METHOD.DELETE)];
const verify = [auth(), menuAccess(MENU.PURCHASE_FPPBJ_VERIFY, ACCESS_METHOD.UPDATE)];
const procure = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.UPDATE)];
// making the order of an approved procurement creates a PO/SPK
const order = [auth(), menuAccess(MENU.PURCHASE, ACCESS_METHOD.CREATE)];
const decide = [auth(), menuAccess(MENU.PURCHASE_APPROVAL_PROC, ACCESS_METHOD.UPDATE)];
// request and IOM files by the requester, quotation files by procurement
const attach = [auth(), menuAccess.any([MENU.PURCHASE_FPPBJ, MENU.PURCHASE], ACCESS_METHOD.UPDATE)];
const readProcurement = [
  auth(),
  menuAccess.any([MENU.PURCHASE, MENU.PURCHASE_APPROVAL_PROC, MENU.PURCHASE_FPPBJ_VERIFY], ACCESS_METHOD.READ),
];

// Import shares the request creation right; template also requires the normal GET/read right.
router.get('/import/template', ...create, menuAccess(MENU.PURCHASE_FPPBJ, ACCESS_METHOD.READ), importController.template);
router.post(
  '/import',
  ...create,
  importController.upload,
  importValidation.validateUpload(importValidation.preview),
  importController.preview
);
router.post(
  '/commit/import',
  ...create,
  importController.upload,
  importValidation.validateUpload(importValidation.commit),
  importController.commit
);

router
  .route('/')
  .post(...create, validate(validation.createPurchaseRequest), controller.createPurchaseRequest)
  .get(...read, validate(validation.getPurchaseRequests), controller.getPurchaseRequests);

router.get('/export', ...read, validate(validation.exportList), controller.exportList);

router.get('/:requestId/export', ...read, validate(validation.exportDocument), controller.exportDocument);

router.get(
  '/:requestId/procurement/export',
  ...readProcurement,
  validate(validation.exportDocument),
  controller.exportProcurementDocument
);

router.get('/:requestId/print', ...read, validate(validation.getPurchaseRequest), controller.printPurchaseRequest);
router.get(
  '/:requestId/procurement/print',
  ...readProcurement,
  validate(validation.getPurchaseRequest),
  controller.printPurchaseProcurement
);
// log of the actions (ajukan, verifikasi, kembalikan, setuju, tolak, batal) with role, step, time and note
router.get('/:requestId/activity', ...read, validate(validation.getPurchaseRequest), controller.getPurchaseRequestActivity);
router
  .route('/:requestId')
  .get(...read, validate(validation.getPurchaseRequest), controller.getPurchaseRequest)
  .put(...update, validate(validation.updatePurchaseRequest), controller.updatePurchaseRequest);

router.post('/:requestId/submit', ...update, validate(validation.submitPurchaseRequest), controller.submitPurchaseRequest);
router.post('/:requestId/verify', ...verify, validate(validation.verifyPurchaseRequest), controller.verifyPurchaseRequest);
router.post('/:requestId/return', ...verify, validate(validation.returnPurchaseRequest), controller.returnPurchaseRequest);
router.post('/:requestId/cancel', ...cancel, validate(validation.cancelPurchaseRequest), controller.cancelPurchaseRequest);

router.put('/:requestId/procurement', ...procure, validate(validation.updateProcurement), controller.updateProcurement);
router.post(
  '/:requestId/procurement/submit',
  ...procure,
  validate(validation.submitProcurement),
  controller.submitProcurement
);
router.post(
  '/:requestId/procurement/approve',
  ...decide,
  validate(validation.approveProcurement),
  controller.approveProcurement
);
router.post(
  '/:requestId/procurement/reject',
  ...decide,
  validate(validation.rejectProcurement),
  controller.rejectProcurement
);

router.post('/:requestId/procurement/orders', ...order, validate(validation.createOrders), controller.createOrders);

// auth and permission first, so nobody without access can write files to disk
router.post(
  '/:requestId/attachments',
  ...attach,
  uploadAttachments,
  validate(validation.uploadAttachments),
  controller.uploadAttachments
);

module.exports = router;
