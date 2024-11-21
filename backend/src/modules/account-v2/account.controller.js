const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const accountService = require('./account.service');

module.exports.createAccount = catchAsync(async (req, res) => {
  const body = { ...req.body, site: req.site.id };
  const account = await accountService.createAccount(body);
  res.status(httpStatus.CREATED).send(account);
});
