const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const service = require('./bankConnection.service');

const listBanks = catchAsync(async (req, res) =>
  ApiResponse.success(res, httpStatus.OK, 'Supported banks retrieved successfully', await service.listBanks())
);

const listConnections = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.OK,
    'Bank connections retrieved successfully',
    await service.listConnections(req.site.id)
  )
);

const getConnectionStatus = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.OK,
    'Bank connection status retrieved successfully',
    await service.getConnectionStatus(req.params.connectionId, req.site.id)
  )
);

const connect = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.CREATED,
    'Bank account connected successfully',
    await service.connect({ ...req.body, site: req.site.id, userId: req.user.id })
  )
);

const submitOtp = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.OK,
    'Token submitted successfully',
    await service.submitOtp(req.params.connectionId, req.site.id, req.body)
  )
);

const rerun = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.OK,
    'Bank check queued successfully',
    await service.rerun(req.params.connectionId, req.site.id)
  )
);

const syncStatements = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.OK,
    'Bank statements synced successfully',
    await service.syncStatements(req.params.connectionId, req.site.id, req.body)
  )
);

const disconnect = catchAsync(async (req, res) =>
  ApiResponse.success(
    res,
    httpStatus.OK,
    'Bank connection removed successfully',
    await service.disconnect(req.params.connectionId, req.site.id)
  )
);

module.exports = { listBanks, listConnections, getConnectionStatus, connect, submitOtp, rerun, syncStatements, disconnect };
