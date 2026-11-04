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

router.route('/summary').get(read(assetController.getSummary));

router.route('/').get(read(validate(assetValidation.getAssets), assetController.getAssets));

router.route('/:assetId').get(read(validate(assetValidation.getAsset), assetController.getAssetDetail));

router.route('/:assetId/schedule').get(read(validate(assetValidation.getAsset), assetController.getAssetSchedule));

module.exports = router;
