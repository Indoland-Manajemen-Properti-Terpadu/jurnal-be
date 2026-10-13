const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const categoryAccountService = require('./categoryAccount.service');

module.exports.getCategoryAccounts = catchAsync(async (req, res) => {
  const categories = await categoryAccountService.getCategoryAccounts();

  res.status(httpStatus.OK).send(categories);
});
