const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const journalTransactionService = require('./journal.service');
const { csvHasError } = require('../../utils/csvHasError');
const pick = require('../../utils/pick');
const { ld } = require('../../utils/lodash');
const ApiResponse = require('../../utils/ApiResponse');
// const { csvHasError } = require('../../utils/csvHasError');

module.exports.createJournalTransaction = catchAsync(async (req, res) => {
  const body = { ...req.body, site: req.site.id, attachments: req.files };
  const data = await journalTransactionService.createJournalTransaction(body);

  return ApiResponse.success(res, httpStatus.CREATED, 'Journal transaction created successfully', data);
});

module.exports.deleteJournalTransaction = catchAsync(async (req, res) => {
  const { journalId } = pick(req.params, ['journalId']);
  await journalTransactionService.deleteJournalTransaction(journalId);
  return ApiResponse.success(res, httpStatus.OK, 'Journal transaction deleted successfully');
});

module.exports.importJournalTransaction = catchAsync(async (req, res) => {
  const data = await journalTransactionService.importJournalTransaction(req.file, req.site.id);
  if (csvHasError(data)) {
    return res.status(httpStatus.BAD_REQUEST).send(data);
  }
  res.status(httpStatus.OK).send(data);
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
  const data = await journalTransactionService.getJournalTransactionByAccount(filter, options);

  return ApiResponse.success(res, httpStatus.OK, 'Get journal transaction by account success', data);
});

module.exports.getJournalTransactionDetail = catchAsync(async (req, res) => {
  const data = await journalTransactionService.getJournalTransactionDetail(req.params.id, req.site.id);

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
