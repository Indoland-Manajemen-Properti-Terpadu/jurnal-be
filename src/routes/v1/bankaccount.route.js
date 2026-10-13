const express = require('express');

const router = express.Router();
const multer = require('multer');
const path = require('path');
const bankAccountController = require('../../controllers/bankAccount.controller');

const upload = multer({ dest: path.join(__dirname, '../../uploads') });

router.post('/import/reconciliation', upload.single('file'), bankAccountController.importReconciliation);

module.exports = router;
