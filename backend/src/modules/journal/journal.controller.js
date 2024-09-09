const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const journalTransactionService = require('./journal.service');
const { csvHasError } = require('../../utils/csvHasError');
// const { csvHasError } = require('../../utils/csvHasError');

module.exports.createJournalTransaction = catchAsync(async (req, res) => {
  const body = { ...req.body, site: req.site.id, attachments: req.files };
  const data = await journalTransactionService.createJournalTransaction(body);
  res.status(httpStatus.OK).send({ data });
});

module.exports.importJournalTransaction = catchAsync(async (req, res) => {
  const data = await journalTransactionService.importJournalTransaction(req.file, req.site.id);
  if (csvHasError(data)) {
    return res.status(httpStatus.BAD_REQUEST).send(data);
  }
  res.status(httpStatus.OK).send(data);
});
