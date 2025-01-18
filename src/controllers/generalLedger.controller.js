const httpStatus = require("http-status");
const { generalLedgerService } = require("../services");
const catchAsync = require("../utils/catchAsync");

const getJournals = catchAsync(async (req, res) => {
  const filter = { site: req.site.id };
  const journals = await generalLedgerService.getJournals(filter);
  res.send(httpStatus.OK, journals);
});

const createGL = catchAsync(async (req, res) => {
  const generalLedger = await generalLedgerService.createGL(req);
  res.status(httpStatus.CREATED).send(generalLedger);
});

module.exports = {
  getJournals,
  createGL,
};
