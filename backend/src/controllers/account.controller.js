const httpStatus = require('http-status');
const catchAsync = require('../utils/catchAsync');
const { accountService } = require('../services');
const pick = require('../utils/pick');

const getAccounts = catchAsync(async (req, res) => {
  const options = pick(req.query, ['sortBy', 'limit', 'page']);
  const filter = pick(req.query, ['name', 'role']);

  const accounts = await accountService.getAccounts(filter, options);
  res.send(httpStatus.CREATED, accounts);
});

const createAccount = catchAsync(async (req, res) => {
  const account = await accountService.createAccount(req.body);
  res.status(httpStatus.CREATED).send(account);
});

module.exports = {
  getAccounts,
  createAccount,
};
