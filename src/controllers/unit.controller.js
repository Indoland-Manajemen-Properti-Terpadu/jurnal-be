const catchAsync = require('../utils/catchAsync');
const { unitService } = require('../services');
const httpStatus = require('http-status');

const getUnits = catchAsync(async (req, res) => {
  const units = await unitService.getUnits(req);

  res.send(httpStatus.OK, units)
});

const createUnit = catchAsync(async (req, res) => {
  const createUnit = await unitService.createUnit(req.body)

  res.send(httpStatus.CREATED, createUnit)
})

const updateTenantUnit = catchAsync(async (req, res) => {
  const updateTenantUnit = await unitService.updateTenantUnit(req.body)

  res.send(updateTenantUnit)
})

module.exports = {
  getUnits,
  createUnit,
  updateTenantUnit
};
