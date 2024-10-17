const express = require('express');
const auth = require('../../middlewares/auth');
const { generalLedgerController } = require('../../controllers');

const router = express.Router();

router.route('/').get(auth(), generalLedgerController.getJournals).post(auth(), generalLedgerController.createGL);

module.exports = router;
