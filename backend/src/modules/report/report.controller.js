const httpStatus = require('http-status');
const reportService = require('./report.service');
const catchAsync = require('../../utils/catchAsync');

module.exports.getReportJournalEntry = catchAsync(async (req, res) => {
  const filter = { site: req.site.id };
  const data = await reportService.getReportJournalEntry(filter);

  res.status(httpStatus.OK).send(data);
});
