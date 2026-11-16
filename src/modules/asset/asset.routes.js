const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const menuAccess = require('../../middlewares/menuAccess');
const apiTokenAuth = require('../../middlewares/apiTokenAuth');
const { MENU, ACCESS_METHOD } = require('../../constant/roles');
const assetController = require('./asset.controller');
const assetValidation = require('./asset.validations');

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

router.route('/summary').get(read(assetController.getSummary));

router
  .route('/')
  .get(read(validate(assetValidation.getAssets), assetController.getAssets))
  .post(create(validate(assetValidation.createAsset), assetController.createAsset));

router
  .route('/:assetId')
  .get(read(validate(assetValidation.getAsset), assetController.getAssetDetail))
  .patch(update(validate(assetValidation.updateAsset), assetController.updateAsset));

router.route('/:assetId/journals').get(read(validate(assetValidation.getAsset), assetController.getAssetJournals));

router.route('/:assetId/schedule').get(read(validate(assetValidation.getAsset), assetController.getAssetSchedule));

router.route('/:assetId/activate').post(update(validate(assetValidation.activateAsset), assetController.activateAsset));

router
  .route('/:assetId/dispose-preview')
  .get(read(validate(assetValidation.disposalPreview), assetController.getDisposalPreview));

router.route('/:assetId/dispose').post(update(validate(assetValidation.disposeAsset), assetController.disposeAsset));

module.exports = router;
