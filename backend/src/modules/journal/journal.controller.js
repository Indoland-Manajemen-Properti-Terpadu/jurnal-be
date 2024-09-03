const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const journalTransactionService = require('./journal.service');

const createJournalTransaction = catchAsync(async (req, res) => {
  const body = { ...req.body, site: req.site.id, attachments: req.files };
  const data = await journalTransactionService.createJournalTransaction(body);
  res.status(httpStatus.OK).send({ data });
});

module.exports = {
  createJournalTransaction,
};
