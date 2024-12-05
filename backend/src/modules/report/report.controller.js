const httpStatus = require('http-status');
const reportService = require('./report.service');
const catchAsync = require('../../utils/catchAsync');
const { pick } = require('lodash');

module.exports.getReportJournalEntry = catchAsync(async (req, res) => {
  const filter = { site: req.site.id };
  // Add date range filtering
  if (req.query.fromDate || req.query.toDate) {
    filter.transactionDate = {};

    if (req.query.fromDate) {
      filter.transactionDate.$gte = new Date(req.query.fromDate);
    }

    if (req.query.toDate) {
      filter.transactionDate.$lte = new Date(req.query.toDate);
    }
  }

  const options = {
    page: req.query.page || 1,
    limit: req.query.limit || 10,
    populate: [{ path: 'transactionDetail' }],
  };

  const data = await reportService.getReportJournalEntry(filter, options);

  res.status(httpStatus.OK).send(data);
});

module.exports.getIncomeStatement = catchAsync(async (req, res) => {
  const filter = { site: req.site.id, ...pick(req.query, ['fromDate', 'toDate']) };
  const datas = await reportService.getIncomeStatement(filter);
  res.status(httpStatus.OK).send(datas);
});
