const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const bankStatementService = require('./bankStatement.service');

module.exports.importBankStatement = catchAsync(async (req, res) => {
  const param = [req.params.accountId, req.file, req.site.id];
  const datas = await bankStatementService.importBankStatementDraft(...param);
  res.status(httpStatus.OK).send(datas);
});

module.exports.submitBankStatement = catchAsync(async (req, res) => {
  const param = [req.params.accountId, req.body, req.site.id];
  const datas = await bankStatementService.submitBankStatement(...param);
  res.status(httpStatus.OK).send(datas);
});

module.exports.getBankStatement = catchAsync(async (req, res) => {
  const param = [req.params.accountId, req.query, req.site.id];
  const datas = await bankStatementService.getBankStatement(...param);
  res.status(httpStatus.OK).send(datas);
});

module.exports.importBankStatements = catchAsync(async (req, res) => {
  const datas = await bankStatementService.importBankStatements(req.body, req.site.id);
  res.status(httpStatus.OK).send(datas);
});
