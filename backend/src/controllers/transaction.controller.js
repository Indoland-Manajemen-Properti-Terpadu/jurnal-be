const httpStatus = require('http-status');
const catchAsync = require('../utils/catchAsync');
const { transactionService } = require('../services');
const pick = require('../utils/pick');

const getTransactions = catchAsync(async (req, res) => {
  const filter = pick(req.query, ['unitId']);
  const options = pick(req.query, ['sortBy', 'limit', 'page']);
  const transactions = await transactionService.getTransactions(filter, options);
  res.status(httpStatus.CREATED).send(transactions);
});

const createTransaction = catchAsync(async (req, res) => {
  const transaction = await transactionService.createTransaction(req.body);
  res.status(httpStatus.CREATED).send(transaction);
});

module.exports = {
  getTransactions,
  createTransaction,
};
