const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const reconService = require('./recon.service');

module.exports.getReconciliation = catchAsync(async (req, res) => {
  const filter = {
    site: req.site.id,
    transactionDetail: { account: req.params.accountId },
  };
  const reconData = await reconService.getReconciliation(filter);

  res.status(httpStatus.OK).send(reconData);
});

module.exports.reconcile = catchAsync(async (req, res) => {
  const { journalTransactionId } = req.params;
  const { bankStatementId } = req.body;

  const reconcile = await reconService.reconcile(journalTransactionId, bankStatementId, req.site.id);

  res.status(httpStatus.OK).send(reconcile);
});

module.exports.matchReconciliation = catchAsync(async (req, res) => {
  const { bankStatementId, journalDetailId } = req.body;
  const reconcile = await reconService.matchReconciliation(bankStatementId, journalDetailId, req.site.id);
  res.status(httpStatus.OK).send(reconcile);
});

module.exports.createAdjustment = catchAsync(async (req, res) => {
  const data = await reconService.createAdjustment(req.body, req.site.id, req.user?.id);
  res.status(httpStatus.OK).send(data);
});
