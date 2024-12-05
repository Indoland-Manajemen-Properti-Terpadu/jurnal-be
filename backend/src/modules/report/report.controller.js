const httpStatus = require('http-status');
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
  const filter1 = { site: req.site.id };

  // Add date range filtering
  if (req.query.fromDate || req.query.toDate) {
    filter1.period = {};
    filter2.transactionDate = {};

    if (req.query.fromDate) {
      filter1.period.$gte = new Date(req.query.fromDate);
      filter2.transactionDate.$gte = new Date(req.query.fromDate);
    }

    if (req.query.toDate) {
      filter1.period.$lte = new Date(req.query.toDate);
      filter2.transactionDate.$lte = new Date(req.query.toDate);
    }
  }

  reports = await reportService.getReportBalance(filter1, filter2);

  res.status(httpStatus.OK).send(reports);
});
