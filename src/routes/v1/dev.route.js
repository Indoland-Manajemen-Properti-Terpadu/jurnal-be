const express = require('express');
const auth = require('../../middlewares/auth');
const devController = require('../../controllers/dev.controller');

const router = express.Router();

router.use(auth());

router.post('/reset-data', devController.resetData);

module.exports = router;
