const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const apiTokenAuth = require('../../middlewares/apiTokenAuth');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const assetController = require('./asset.controller');
const assetValidation = require('./asset.validations');
const { uploadPhotos } = require('./asset.upload');
const { upload } = require('../../utils/multer');
const importController = require('./asset.import.controller');
const importValidation = require('../productImport/productImport.validations');

const router = express.Router();

const read = (...additionalMiddlewares) => [auth(), menuAccess(MENU.ASSET, ACCESS_METHOD.READ), ...additionalMiddlewares];

// server-to-server: proapps owns the asset register and pushes snapshots
router.route('/sync').post(apiTokenAuth(), validate(assetValidation.syncAssets), assetController.syncAssets);

const create = (...additionalMiddlewares) => [
  auth(),
  menuAccess(MENU.ASSET, ACCESS_METHOD.CREATE),
  ...additionalMiddlewares,
];

const update = (...additionalMiddlewares) => [
  auth(),
  menuAccess(MENU.ASSET, ACCESS_METHOD.UPDATE),
  ...additionalMiddlewares,
];

const remove = (...additionalMiddlewares) => [
  auth(),
  menuAccess(MENU.ASSET, ACCESS_METHOD.DELETE),
  ...additionalMiddlewares,
];

// photos are uploaded first and the asset then carries their links; auth and permission before the files hit the disk
router.route('/photos').post(create(uploadPhotos, assetController.uploadPhotos));

router.route('/summary').get(read(assetController.getSummary));

router.route('/import/template').get(read(importController.template));
router
  .route('/import/preview')
  .post(create(upload.single('file'), importValidation.validateUpload(importValidation.preview), importController.preview));
router
  .route('/import')
  .post(create(upload.single('file'), importValidation.validateUpload(importValidation.commit), importController.commit));

// books the monthly depreciation (journals); the same right as activating an asset
router.route('/depreciation/run').post(update(validate(assetValidation.runDepreciation), assetController.runDepreciation));

// server-to-server: proapps deleted the asset on its side (before `/:assetId`, which would take `external` as an id)
router
  .route('/external/:externalId')
  .delete(apiTokenAuth(), validate(assetValidation.deleteAssetByExternalId), assetController.deleteAssetByExternalId);

router
  .route('/')
  .get(read(validate(assetValidation.getAssets), assetController.getAssets))
  .post(create(validate(assetValidation.createAsset), assetController.createAsset));

router
  .route('/:assetId')
  .get(read(validate(assetValidation.getAsset), assetController.getAssetDetail))
  .patch(update(validate(assetValidation.updateAsset), assetController.updateAsset))
  .delete(remove(validate(assetValidation.deleteAsset), assetController.deleteAsset));

router.route('/:assetId/journals').get(read(validate(assetValidation.getAsset), assetController.getAssetJournals));

router.route('/:assetId/schedule').get(read(validate(assetValidation.getAsset), assetController.getAssetSchedule));

router.route('/:assetId/activate').post(update(validate(assetValidation.activateAsset), assetController.activateAsset));

router
  .route('/:assetId/dispose-preview')
  .get(read(validate(assetValidation.disposalPreview), assetController.getDisposalPreview));

router.route('/:assetId/dispose').post(update(validate(assetValidation.disposeAsset), assetController.disposeAsset));

module.exports = router;
