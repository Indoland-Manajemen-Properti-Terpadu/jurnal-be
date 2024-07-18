const catchAsync = require('../utils/catchAsync');
const { tenantService } = require('../services');
const httpStatus = require('http-status');

const getTenants = catchAsync(async (req, res) => {
  const tenants = await tenantService.getTenants(req);

  res.send(httpStatus.OK, tenants)
});

const createTenant = catchAsync(async (req, res) => {
  const createTenant = await tenantService.createTenant(req.body)

  res.send(httpStatus.CREATED, createTenant)
})

module.exports = {
  getTenants,
  createTenant
};
