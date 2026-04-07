const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const accountService = require('./account.service');
const pick = require('../../utils/pick');
const ApiError = require('../../utils/ApiError');

module.exports.getAccounts = catchAsync(async (req, res) => {
  // get current datetime
  const now = new Date();
  const isMigrate = now < new Date('2026-04-07 10:19');

  if (isMigrate) {
    await accountService.migrateAccount(req.site.id);
  }

  const filter = { ...pick(req.query, ['name', 'role']), site: req.site.id, level: 'master' };
  const accounts = await accountService.getAccounts(filter, req);
  res.status(httpStatus.OK).send(accounts);
});

module.exports.getAccount = catchAsync(async (req, res) => {
  const account = await accountService.getAccountById(req.params.accountId);
  if (!account) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Account not found');
  }
  res.send(account);
});

module.exports.updateAccount = catchAsync(async (req, res) => {
  const account = await accountService.updateAccountById(req.params.accountId, req.body);
  res.send(account);
});

module.exports.createAccount = catchAsync(async (req, res) => {
  const body = { ...req.body, site: req.site.id };
  const account = await accountService.createAccount(body);
  res.status(httpStatus.CREATED).send(account);
});

module.exports.deleteAccount = catchAsync(async (req, res) => {
  await accountService.deleteAccountByIds(req.body.accountIds, req.site.id);
  res.status(httpStatus.NO_CONTENT).send();
});

module.exports.importAccount = catchAsync(async (req, res) => {
  const accounts = await accountService.importAccount(req.file, req.site.id);

  res.status(httpStatus.OK).send(accounts);
});

module.exports.confirmImportAccount = catchAsync(async (req, res) => {
  const createAccounts = await accountService.confirmImportAccount(req.body.correctData, req.site.id);

  res.status(httpStatus.OK).send(createAccounts);
});

module.exports.getDraftCashAccount = catchAsync(async (req, res) => {
  const filter = { site: req.site.id };
  const draftAccount = await accountService.getDraftCashAccount(filter);
  res.status(httpStatus.OK).send(
    draftAccount || {
      status: false,
    }
  );
});

module.exports.draftCashAccount = catchAsync(async (req, res) => {
  const accounts = await accountService.draftCashAccount(req.body, req.site.id);
  res.status(httpStatus.OK).send(accounts);
});

module.exports.commitCashAccount = catchAsync(async (req, res) => {
  const accounts = await accountService.commitCashAccount(req.body, req.site.id);
  res.status(httpStatus.OK).send(accounts);
});
