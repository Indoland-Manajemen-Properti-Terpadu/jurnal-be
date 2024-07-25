const httpStatus = require('http-status');
const catchAsync = require('../utils/catchAsync');
const { bankAccountService } = require('../services');
const { Transaction } = require('../models');

const importReconciliation = catchAsync(async (req, res) => {
  const transactions = await Transaction.find({ paymentAccount: req.body.account });
  const formattedData = await bankAccountService.importReconciliation(req);

  res.send(httpStatus.OK, {
    recondData: formattedData,
    transactions: transactions,
  });
});

module.exports = {
  importReconciliation,
};
