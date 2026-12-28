const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const accountService = require('./account.service');
const pick = require('../../utils/pick');
const ApiError = require('../../utils/ApiError');
const ApiResponse = require('../../utils/ApiResponse');

const getSiteId = (req) => {
  const siteId = req.site && (req.site.id || req.site._id || req.site);
  if (!siteId) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Site ID is missing in request');
  }
  return siteId.toString();
};

module.exports.getAccounts = catchAsync(async (req, res) => {
  const siteId = getSiteId(req);
  const filter = {
    ...pick(req.query, ['name', 'role']),
    site: siteId,
    level: 'master',
  };
  const accounts = await accountService.getAccounts(filter, req);
  res.status(httpStatus.OK).send(accounts);
});

module.exports.getFilteredAccounts = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || getSiteId(req);
  const accounts = await accountService.getAccountsFilteredByMappingCategory(siteId, req.query.category);
  return ApiResponse.success(res, httpStatus.OK, 'Success', accounts);
});

module.exports.getSimpleAccounts = catchAsync(async (req, res) => {
  const siteId = req.query.siteId || getSiteId(req);
  const accounts = await accountService.getSimpleAccounts(siteId, {
    type: req.query.type || undefined,
    isBankAndCash: req.query.isBankAndCash,
    excludeClearingAccounts: req.query.excludeClearingAccounts,
    includePettyCashAccount: req.query.includePettyCashAccount,
    includeHeadAccount: req.query.includeHeadAccount,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Success', accounts);
});

module.exports.getAccount = catchAsync(async (req, res) => {
  const account = await accountService.getAccountById(req.params.accountId, getSiteId(req));
  if (!account) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Account not found');
  }
  return ApiResponse.success(res, httpStatus.OK, 'Get account success', account);
});

module.exports.updateAccount = catchAsync(async (req, res) => {
  const account = await accountService.updateAccountById(req.params.accountId, req.body, getSiteId(req));
  return ApiResponse.success(res, httpStatus.OK, 'Account updated successfully', account);
});

module.exports.createAccount = catchAsync(async (req, res) => {
  const body = {
    ...req.body,
    site: getSiteId(req),
  };
  const account = await accountService.createAccount(body);
  return ApiResponse.success(res, httpStatus.CREATED, 'Account created successfully', account);
});

module.exports.deleteAccount = catchAsync(async (req, res) => {
  await accountService.deleteAccountByIds(req.body.accountIds, getSiteId(req));
  return ApiResponse.success(res, httpStatus.OK, 'Accounts deleted successfully');
});

module.exports.importAccount = catchAsync(async (req, res) => {
  const accounts = await accountService.importAccount(req.file, getSiteId(req), req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Pratinjau impor akun berhasil', accounts);
});

module.exports.confirmImportAccount = catchAsync(async (req, res) => {
  const createAccounts = await accountService.confirmImportAccount(req.body.correctData, getSiteId(req), {
    file: req.file,
    previewToken: req.body.previewToken,
    performedBy: req.user.id,
    performedByName: req.user.name,
  });
  return ApiResponse.success(res, httpStatus.OK, 'Impor akun berhasil disimpan', {
    imported: createAccounts.length,
    importedLines: createAccounts.length,
    failed: 0,
  });
});

module.exports.downloadImportTemplate = catchAsync(async (req, res) => {
  const buffer = await accountService.downloadImportTemplate(getSiteId(req));
  res.setHeader('Content-Disposition', 'attachment; filename="account-import-template.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  return res.send(buffer);
});

module.exports.exportAccounts = catchAsync(async (req, res) => {
  const buffer = await accountService.exportAccounts(getSiteId(req));
  res.setHeader('Content-Disposition', 'attachment; filename="accounts-export.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  return res.send(buffer);
});

module.exports.getDraftCashAccount = catchAsync(async (req, res) => {
  const filter = {
    site: getSiteId(req),
  };
  try {
    const draftAccount = await accountService.getDraftCashAccount(filter);
    return ApiResponse.success(res, httpStatus.OK, 'Get draft account success', draftAccount);
  } catch (err) {
    if (err.statusCode === httpStatus.NOT_FOUND) {
      return ApiResponse.success(res, httpStatus.OK, 'No draft found', {
        status: false,
      });
    }
    throw err;
  }
});

module.exports.getAccountDraftLogs = catchAsync(async (req, res) => {
  const logs = await accountService.getAccountDraftLogs(getSiteId(req));
  return ApiResponse.success(res, httpStatus.OK, 'Get account draft logs success', logs);
});

module.exports.draftCashAccount = catchAsync(async (req, res) => {
  // a draft may be unbalanced (work in progress); publish books any difference to opening balance equity
  const accounts = await accountService.draftCashAccount(req.body, getSiteId(req));
  return ApiResponse.success(res, httpStatus.OK, 'Draft cash account saved', accounts);
});

module.exports.commitCashAccount = catchAsync(async (req, res) => {
  // balance validation (debit = credit, no duplicates/negatives) lives in the service
  const accounts = await accountService.commitCashAccount(req.body, getSiteId(req), req.user.id);
  return ApiResponse.success(res, httpStatus.OK, 'Opening balance published successfully', accounts);
});

module.exports.getCOA = catchAsync(async (req, res) => {
  const userRoleIds = req.user.accessRole.map((role) => role.id);
  const filter = {
    site: getSiteId(req),
    userId: req.user.id,
    userRoleIds,
  };
  const groups = await accountService.getAccountsGroupedByCategory(filter);
  return ApiResponse.success(res, httpStatus.OK, 'Get COA success', groups);
});

module.exports.archiveAccount = catchAsync(async (req, res) => {
  const account = await accountService.archiveAccount(req.params.accountId, getSiteId(req));
  const message = account.isArchived ? 'Account archived successfully' : 'Account unarchived successfully';
  return ApiResponse.success(res, httpStatus.OK, message, account);
});

module.exports.getCategoryInfo = catchAsync(async (req, res) => {
  const { categoryId } = req.params;
  const { excludeAccountId } = req.query;
  const info = await accountService.getCategoryInfo(categoryId, getSiteId(req), excludeAccountId || null);
  return ApiResponse.success(res, httpStatus.OK, 'Get category info success', info);
});

module.exports.getAccountResetStatus = catchAsync(async (req, res) => {
  const result = await accountService.getAccountResetStatus(getSiteId(req));
  return ApiResponse.success(res, httpStatus.OK, 'Get account reset status success', result);
});

module.exports.resetAccount = catchAsync(async (req, res) => {
  const result = await accountService.resetAccount(getSiteId(req));
  return ApiResponse.success(res, httpStatus.OK, result.message, result);
});
