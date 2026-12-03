const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const controller = require('./assetReport.controller');
const validation = require('./assetReport.validations');
const { uploadAssetReport, uploadEvidence, uploadSignature, cleanFilesOnError } = require('./assetReport.upload');

const router = express.Router();

// approvers may not hold `Asset`, but must see the reports waiting for them
const read = [auth(), menuAccess.any([MENU.ASSET, MENU.ASSET_WRITE_OFF, MENU.ASSET_WRITE_OFF_APPROVAL], ACCESS_METHOD.READ)];
// proposing a release has its own menu, so it can be given apart from changing assets (Settings > Roles)
const create = [auth(), menuAccess(MENU.ASSET_WRITE_OFF, ACCESS_METHOD.CREATE)];
// the service checks the role of the level the report waits for (Settings > Alur Persetujuan)
const decide = [auth(), menuAccess(MENU.ASSET_WRITE_OFF_APPROVAL, ACCESS_METHOD.UPDATE)];

router
  .route('/')
  // auth and permission first, so nobody without access can write files to disk
  .post(
    ...create,
    uploadAssetReport,
    cleanFilesOnError(validate(validation.createAssetReport)),
    controller.createAssetReport
  )
  .get(...read, validate(validation.getAssetReports), controller.getAssetReports);

router.get('/:reportId', ...read, validate(validation.getAssetReport), controller.getAssetReport);
router.post(
  '/:reportId/attachments',
  ...create,
  uploadEvidence,
  cleanFilesOnError(validate(validation.addAttachments)),
  controller.uploadAttachments
);
router.get('/:reportId/pdf', ...read, validate(validation.getAssetReport), controller.printAssetReport);
// the approver signs: an image is uploaded with the approval
router.post(
  '/:reportId/approve',
  ...decide,
  uploadSignature,
  cleanFilesOnError(validate(validation.approveAssetReport)),
  controller.approveAssetReport
);
router.post('/:reportId/reject', ...decide, validate(validation.rejectAssetReport), controller.rejectAssetReport);
router.post(
  '/:reportId/cancel',
  auth(),
  menuAccess(MENU.ASSET_WRITE_OFF, ACCESS_METHOD.DELETE),
  validate(validation.getAssetReport),
  controller.cancelAssetReport
);

module.exports = router;
