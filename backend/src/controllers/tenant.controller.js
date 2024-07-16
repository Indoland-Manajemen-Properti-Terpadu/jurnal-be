const catchAsync = require('../utils/catchAsync');
const { tenantService } = require('../services');
const httpStatus = require('http-status');

const getTenants = catchAsync(async (req, res) => {
  const tenants = await tenantService.getTenants(req);

  res.send(httpStatus.OK, tenants)
});

module.exports = {
  getTenants,
};
