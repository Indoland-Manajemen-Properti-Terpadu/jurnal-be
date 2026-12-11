const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const pick = require('../../utils/pick');
const bankReconciliationService = require('./bankReconciliation.service');

const importBankStatements = catchAsync(async (req, res) => {
  const data = await bankReconciliationService.importBankStatements({
    accountId: req.body.accountId,
    entries: req.body.entries,
    file: req.file,
    site: req.site.id,
  });

  return ApiResponse.success(res, httpStatus.CREATED, 'Bank statements preview generated successfully', data);
});

const confirmImportBankStatements = catchAsync(async (req, res) => {
  const data = await bankReconciliationService.confirmImportBankStatements({
    accountId: req.body.accountId,
    statements: req.body.statements,
    site: req.site.id,
  });

  return ApiResponse.success(res, httpStatus.CREATED, 'Bank statements imported successfully', data);
});

const getBankStatements = catchAsync(async (req, res) => {
  const filters = pick(req.query, [
    'accountId',
    'isReconciled',
    'startDate',
    'endDate',
    'minAmount',
    'maxAmount',
    'direction',
    'search',
  ]);

  const options = pick(req.query, ['sortBy', 'limit', 'page']);
  options.autopopulate = false;
  if (!options.sortBy) {
    options.sortBy = 'date:desc,createdAt:desc';
  }

  const data = await bankReconciliationService.getBankStatements(filters, options, req.site.id);

  return ApiResponse.success(res, httpStatus.OK, 'Get bank statements success', data);
});

const getReconciliationData = catchAsync(async (req, res) => {
  const options = pick(req.query, ['recommendationLimit', 'maxDayDiff']);
  const data = await bankReconciliationService.getReconciliationData(req.params.accountId, req.site.id, options);

  return ApiResponse.success(res, httpStatus.OK, 'Get reconciliation data success', data);
});

const getUnreconciledJournalDetails = catchAsync(async (req, res) => {
  const options = pick(req.query, ['limit', 'page', 'search', 'startDate', 'endDate', 'direction', 'sortBy']);
  const data = await bankReconciliationService.getUnreconciledJournalDetails(req.params.accountId, req.site.id, options);

  return ApiResponse.success(res, httpStatus.OK, 'Get unreconciled journal details success', data);
});

const getUnreconciledJournalDetailsByBankStatement = catchAsync(async (req, res) => {
  const options = pick(req.query, ['limit', 'page', 'search']);
  const data = await bankReconciliationService.getUnreconciledJournalDetailsByBankStatement(
    req.params.bankStatementId,
    req.site.id,
    options
  );

  return ApiResponse.success(res, httpStatus.OK, 'Get unreconciled journal details success', data);
});

const matchReconciliation = catchAsync(async (req, res) => {
  const data = await bankReconciliationService.matchReconciliation(
    {
      bankStatementId: req.body.bankStatementId,
      journalDetailId: req.body.journalDetailId,
      site: req.site.id,
    },
    req.user.id
  );

  return ApiResponse.success(res, httpStatus.OK, 'Bank statement matched successfully', data);
});

const matchReconciliationOneToMany = catchAsync(async (req, res) => {
  const data = await bankReconciliationService.matchReconciliationOneToMany(
    {
      bankStatementId: req.body.bankStatementId,
      journalDetailIds: req.body.journalDetailIds,
      notes: req.body.notes,
      site: req.site.id,
    },
    req.user.id
  );

  return ApiResponse.success(
    res,
    httpStatus.CREATED,
    'Bank statement matched to multiple journal details successfully',
    data
  );
});

const matchReconciliationMultipleOneToMany = catchAsync(async (req, res) => {
  const data = await bankReconciliationService.matchReconciliationMultipleOneToMany(
    {
      matches: req.body.matches,
      site: req.site.id,
    },
    req.user.id
  );

  return ApiResponse.success(res, httpStatus.CREATED, 'Bank statements matched to journal details successfully', data);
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

const deleteBankStatement = catchAsync(async (req, res) => {
  await bankReconciliationService.deleteBankStatement(req.params.bankStatementId, req.site.id);

  return ApiResponse.success(res, httpStatus.OK, 'Bank statement deleted successfully');
});

const getMappingCashList = catchAsync(async (req, res) => {
  const filters = pick(req.query, ['startDate', 'endDate', 'minAmount', 'maxAmount', 'direction', 'search']);
  filters.accountId = req.params.accountId;
  filters.isReconciled = false;

  const options = pick(req.query, ['sortBy', 'limit', 'page']);
  options.autopopulate = false;
  if (!options.sortBy) {
    options.sortBy = 'date:desc,createdAt:desc';
  }

  const data = await bankReconciliationService.getBankStatements(filters, options, req.site.id);

  return ApiResponse.success(res, httpStatus.OK, 'Get mapping cash list success', data);
});

const getMappingCashDetail = catchAsync(async (req, res) => {
  const data = await bankReconciliationService.getBankStatementById(req.params.bankStatementId, req.site.id);

  return ApiResponse.success(res, httpStatus.OK, 'Get mapping cash detail success', data);
});

const createMappingCash = catchAsync(async (req, res) => {
  const data = await bankReconciliationService.createMappingCash(
    {
      bankStatementId: req.body.bankStatementId,
      accountId: req.body.accountId,
      taxId: req.body.taxId,
      notes: req.body.notes,
      description: req.body.description,
    },
    req.site.id,
    req.user.id
  );

  return ApiResponse.success(res, httpStatus.CREATED, 'Mapping cash created successfully', data);
});

const cancelReconciliation = catchAsync(async (req, res) => {
  const data = await bankReconciliationService.cancelReconciliation(req.params.matchId, req.site.id, req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Reconciliation match cancelled successfully', data);
});

const getReconciliationMatches = catchAsync(async (req, res) => {
  const data = await bankReconciliationService.getReconciliationMatches(req.query, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Reconciliation matches retrieved successfully', data);
});

module.exports = {
  cancelReconciliation,
  getReconciliationMatches,
  getUnreconciledJournalDetails,
  getMappingCashList,
  getMappingCashDetail,
  createMappingCash,
  importBankStatements,
  confirmImportBankStatements,
  getBankStatements,
  getReconciliationData,
  getUnreconciledJournalDetailsByBankStatement,
  matchReconciliation,
  matchReconciliationOneToMany,
  matchReconciliationMultipleOneToMany,
  createReconciliationAdjustment,
  deleteBankStatement,
};
