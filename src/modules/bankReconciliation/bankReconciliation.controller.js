const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const bankReconciliationService = require('./bankReconciliation.service');

const importBankStatements = catchAsync(async (req, res) => {
  const data = await bankReconciliationService.importBankStatements({
    accountId: req.body.accountId,
    entries: req.body.entries,
    file: req.file,
    site: req.site.id,
  });

  return ApiResponse.success(res, httpStatus.CREATED, 'Bank statements imported successfully', data);
});

const getReconciliationData = catchAsync(async (req, res) => {
  const data = await bankReconciliationService.getReconciliationData(req.params.accountId, req.site.id);

  return ApiResponse.success(res, httpStatus.OK, 'Get reconciliation data success', data);
});

const matchReconciliation = catchAsync(async (req, res) => {
  const data = await bankReconciliationService.matchReconciliation({
    bankStatementId: req.body.bankStatementId,
    journalDetailId: req.body.journalDetailId,
    site: req.site.id,
  });

  return ApiResponse.success(res, httpStatus.OK, 'Bank statement matched successfully', data);
});

const createReconciliationAdjustment = catchAsync(async (req, res) => {
  const data = await bankReconciliationService.createReconciliationAdjustment(
    {
      bankStatementId: req.body.bankStatementId,
      adjustmentAccountId: req.body.adjustmentAccountId,
      notes: req.body.notes,
      description: req.body.description,
    },
    req.site.id,
    req.user.id
  );

  return ApiResponse.success(res, httpStatus.CREATED, 'Reconciliation adjustment created successfully', data);
});

module.exports = {
  importBankStatements,
  getReconciliationData,
  matchReconciliation,
  createReconciliationAdjustment,
};
