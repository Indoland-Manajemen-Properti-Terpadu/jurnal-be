const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const reconService = require('./recon.service');
const pick = require('../../utils/pick');

module.exports.getReconciliation = catchAsync(async (req, res) => {
  const param = [req.params.accountId, req.query, req.site.id];
  const filter = {
    site: req.site.id,
    transactionDetail: { account: req.params.accountId },
  };
  const options = pick(req.query, ['sortBy', 'limit', 'page', 'transactionDate', 'query']);

  const reconData = await reconService.getReconciliation(param, filter, options);

  res.status(httpStatus.OK).send(reconData);
});

module.exports.reconcile = catchAsync(async (req, res) => {
  const journalTransactionId = req.params.journalTransactionId;
  const bankStatementId = req.body.bankStatementId;

  const reconcile = await reconService.reconcile(journalTransactionId, bankStatementId);

  res.status(httpStatus.OK).send(reconcile);
});
