const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const accountService = require('./account.service');

module.exports.getDraftCashAccount = catchAsync(async (req, res) => {
  const draftAccount = await accountService.getDraftCashAccount(req.site.id);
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
  const accounts = await accountService.commitCashAccount(req.params.draftId, req.body, req.site.id);
  res.status(httpStatus.OK).send(accounts);
});

module.exports.commitCashAccountByDraftId = catchAsync(async (req, res) => {
  const accounts = await accountService.commitCashAccount(req.params.draftId, req.body, req.site.id);
  res.status(httpStatus.OK).send(accounts);
});
