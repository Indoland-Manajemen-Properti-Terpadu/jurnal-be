const express = require('express');
const validate = require('../../middlewares/validate');
const accountController = require('../../controllers/account.controller');
const accountValidation = require('../../validations/account.validation');
const auth = require('../../middlewares/auth');

const router = express.Router();

router
  .route('/')
  .get(auth(), accountController.getAccounts)
  .post(auth(), validate(accountValidation.createAccount), accountController.createAccount);

router.route('/set/draft-start-amount').post(auth(), accountController.setStartAmount)
router.route('/set/save-start-amount').post(auth(), accountController.saveStartAmount)

router
  .route('/:accountId')
  .get(auth(), accountController.getAccount)
  .patch(accountController.updateAccount)
  .delete(accountController.deleteAccount);

module.exports = router;
