const httpStatus = require('http-status');
const catchAsync = require('../../utils/catchAsync');
const ApiResponse = require('../../utils/ApiResponse');
const backupService = require('./backup.service');

const backupDatabase = catchAsync(async (req, res) => {
  const filename = await backupService.backupDatabase();
  return ApiResponse.success(res, httpStatus.CREATED, 'Database backed up successfully', { filename });
});

const listBackups = catchAsync(async (req, res) => {
  const backups = await backupService.listBackups();
  return ApiResponse.success(res, httpStatus.OK, 'Retrieved backup list', backups);
});

const restoreDatabase = catchAsync(async (req, res) => {
  const { filename } = req.body;
  if (!filename) {
    return res.status(httpStatus.BAD_REQUEST).send({ message: 'Filename is required' });
  }

  try {
    await backupService.restoreDatabase(filename);
    return ApiResponse.success(res, httpStatus.OK, 'Database restored successfully');
  } catch (error) {
    if (error.message === 'Backup file not found') {
      return res.status(httpStatus.NOT_FOUND).send({ message: error.message });
    }
    throw error;
  }
});

module.exports = {
  backupDatabase,
  listBackups,
  restoreDatabase,
};
