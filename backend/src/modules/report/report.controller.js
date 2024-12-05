const httpStatus = require('http-status');
const { pick } = require('lodash');
const reportService = require('./report.service');
const catchAsync = require('../../utils/catchAsync');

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

  const data = await reportService.getReportJournalEntry(filter);

  res.status(httpStatus.OK).send(data);
});

module.exports.getReportBalance = catchAsync(async (req, res) => {
  const filter2 = { site: req.site.id };
  const filter1 = { site: req.site.id, deleted: false };

  // Add date range filtering
  if (req.query.fromDate || req.query.toDate) {
    filter2.transactionDate = {};

    if (req.query.fromDate) {
      filter2.transactionDate.$gte = new Date(req.query.fromDate);
    }

    if (req.query.toDate) {
      filter2.transactionDate.$lte = new Date(req.query.toDate);
    }
  }

  const reports = await reportService.getReportBalance(filter1, filter2, req);

  res.status(httpStatus.OK).send(reports);
});

module.exports.getIncomeStatement = catchAsync(async (req, res) => {
  const filter = { site: req.site.id, ...pick(req.query, ['fromDate', 'toDate']) };
  const datas = await reportService.getIncomeStatement(filter);
  res.status(httpStatus.OK).send(datas);
});
