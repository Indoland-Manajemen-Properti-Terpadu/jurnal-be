const httpStatus = require('http-status');
const catchAsync = require('../utils/catchAsync');
const pick = require('../utils/pick');
const { accountService } = require('../services');
const ApiError = require('../utils/ApiError');
const { csvHasError } = require('../utils/csvHasError');

const getAccounts = catchAsync(async (req, res) => {
  const filter = { ...pick(req.query, ['name', 'role']), site: req.site.id, level: 'master' };
  const accounts = await accountService.getAccounts(filter, req);
  res.status(httpStatus.OK).send(accounts);
});

const createAccount = catchAsync(async (req, res) => {
  const body = { ...req.body, site: req.site.id };
  const account = await accountService.createAccount(body);
  res.status(httpStatus.CREATED).send(account);
});

const getAccount = catchAsync(async (req, res) => {
  const account = await accountService.getAccountById(req.params.accountId);
  if (!account) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Account not found');
  }
  res.send(account);
});

const updateAccount = catchAsync(async (req, res) => {
  const account = await accountService.updateAccountById(req.params.accountId, req.body);
  res.send(account);
});

const deleteAccount = catchAsync(async (req, res) => {
  await accountService.deleteAccountByIds(req.body.accountIds);
  res.status(httpStatus.NO_CONTENT).send();
});

const setStartAmount = catchAsync(async (req, res) => {
  const accounts = await accountService.setStartAmount(req.body);
  res.status(httpStatus.OK).send(accounts);
});

const saveStartAmount = catchAsync(async (req, res) => {
  const filter = { site: req.site.id };
  const accounts = await accountService.saveStartAmount(filter);
  res.status(httpStatus.OK).send(accounts);
});

const importAccount = catchAsync(async (req, res) => {
  const accounts = await accountService.importAccount(req.file, req.site.id)

  res.status(httpStatus.OK).send(accounts)
})

const confirmImportAccount = catchAsync(async (req, res) => {
  const importAccount = await accountService.confirmImportAccount(req.body.correctData, req.site.id);
  res.status(httpStatus.OK).send(importAccount)
})

module.exports = {
  getAccounts,
  createAccount,
  getAccount,
  updateAccount,
  deleteAccount,
  setStartAmount,
  saveStartAmount,
  importAccount,
  confirmImportAccount
};
