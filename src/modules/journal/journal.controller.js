const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const catchAsync = require('../../utils/catchAsync');
const journalTransactionService = require('./journal.service');
const auditLogService = require('./journalAuditLog.service');
const { csvHasError } = require('../../utils/csvHasError');
const pick = require('../../utils/pick');
const { ld } = require('../../utils/lodash');
const ApiResponse = require('../../utils/ApiResponse');
const { API_ACTOR } = require('../../constant/actor');
// const { csvHasError } = require('../../utils/csvHasError');

module.exports.createJournalTransaction = catchAsync(async (req, res) => {
  const body = { ...req.body, site: req.site.id, attachments: req.files };
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  const data = await journalTransactionService.createJournalTransaction(body, null, performedBy);

  return ApiResponse.success(res, httpStatus.CREATED, 'Journal transaction created successfully', data);
});

module.exports.createExternalJournalTransaction = catchAsync(async (req, res) => {
  if (!req.site || !req.site.id) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Site ID is required (header x-site-id or query siteId)');
  }
  const payload = {
    ...req.body,
    site: req.site.id,
    attachments: req.files || [],
  };
  const pendingChange = await journalTransactionService.createExternalJournalTransaction(payload);
  return ApiResponse.success(
    res,
    httpStatus.CREATED,
    'Journal entry request submitted successfully as pending change',
    pendingChange
  );
});

module.exports.voidJournalTransaction = catchAsync(async (req, res) => {
  const { journalId } = pick(req.params, ['journalId']);
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  await journalTransactionService.voidJournalTransaction(journalId, performedBy);
  return ApiResponse.success(res, httpStatus.OK, 'Journal transaction voided and reversed successfully');
});

module.exports.importJournalTransaction = catchAsync(async (req, res) => {
  const data = await journalTransactionService.importJournalTransaction(req.file, req.site.id);
  if (csvHasError(data)) {
    return res.status(httpStatus.BAD_REQUEST).send(data);
  }
  res.status(httpStatus.OK).send(data);
});

module.exports.getJournalTransactions = catchAsync(async (req, res) => {
  const asArray = (value) => (value === undefined ? undefined : [].concat(value));
  const { account, tags, status, ...query } = req.query;
  const filters = {
    ...pick(query, ['startDate', 'endDate', 'transactionType', 'source', 'search']),
    status: asArray(status),
    tags: asArray(tags),
    accounts: asArray(account),
  };
  const options = pick(query, ['sortBy', 'limit', 'page']);
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  const data = await journalTransactionService.getJournalTransactions({ site: req.site.id, filters, options }, performedBy);

  return ApiResponse.success(res, httpStatus.OK, 'Get journal transactions success', data);
});

module.exports.getJournalTransactionByAccount = catchAsync(async (req, res) => {
  const ldQuery = ld.chain(req.params).pick(['account']);
  const filter = {
    site: req.site.id,
  };
  const options = pick(req.query, ['sortBy', 'limit', 'page', 'transactionDate']);
  options.autopopulate = false;

  if (!ldQuery.isEmpty().value()) {
    filter.transactionDetail = ldQuery.value();
  }
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  const data = await journalTransactionService.getJournalTransactionByAccount(filter, options, performedBy);

  return ApiResponse.success(res, httpStatus.OK, 'Get journal transaction by account success', data);
});

module.exports.getJournalTransactionDetail = catchAsync(async (req, res) => {
  const performedBy = req.user?.isApiToken ? API_ACTOR : req.user?.id;
  const data = await journalTransactionService.getJournalTransactionDetail(req.params.id, req.site.id, performedBy);

  return ApiResponse.success(res, httpStatus.OK, 'Get journal transaction detail success', data);
});

module.exports.getJournalTransactionByAccountReconcile = catchAsync(async (req, res) => {
  const ldQuery = ld.chain(req.params).pick(['account']);
  const filter = {
    site: req.site.id,
    ...pick(req.query, ['startDate', 'endDate', 'expenditure', 'query']),
  };
  const options = pick(req.query, ['sortBy', 'limit', 'page', 'query']);
  options.autopopulate = false;

  if (!ldQuery.isEmpty().value()) {
    filter.transactionDetail = ldQuery.value();
  }
  const data = await journalTransactionService.getJournalTransactionByAccountReconcile(filter, options);
  res.status(httpStatus.OK).send({ data });
});

module.exports.getJournalAuditLogs = catchAsync(async (req, res) => {
  const filter = { site: req.site.id };
  const { action, journal, startDate, endDate } = req.query;
  if (action) filter.action = action;
  if (journal) filter.journal = journal;
  if (startDate || endDate) {
    filter.createdAt = {};
    if (startDate) filter.createdAt.$gte = new Date(startDate);
    if (endDate) filter.createdAt.$lte = new Date(`${endDate}T23:59:59.999Z`);
  }
  const options = pick(req.query, ['sortBy', 'limit', 'page']);
  if (!options.sortBy) options.sortBy = 'createdAt:desc';

  const data = await auditLogService.getAuditLogs(filter, options);
  return ApiResponse.success(res, httpStatus.OK, 'Get journal audit logs success', data);
});

module.exports.getJournalAuditLogDetail = catchAsync(async (req, res) => {
  const data = await auditLogService.getAuditLogDetail(req.params.id, req.site.id);
  return ApiResponse.success(res, httpStatus.OK, 'Get journal audit log detail success', data);
});
