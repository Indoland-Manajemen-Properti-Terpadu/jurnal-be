const express = require('express');
const validate = require('../../middlewares/validate');
const accountController = require('../../controllers/account.controller');
const accountValidation = require('../../validations/account.validation');

const router = express.Router();

router
  .route('/')
  .get(accountController.getAccounts)
  .post(validate(accountValidation.createAccount), accountController.createAccount);

router
  .route('/:accountId')
  .get(accountController.getAccount)
  .patch(accountController.updateAccount)
  .delete(accountController.deleteAccount);

module.exports = router;
