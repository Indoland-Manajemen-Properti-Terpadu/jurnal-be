const httpStatus = require('http-status');
const { JournalTransactionDetail } = require('./journalDetail.model');
const ApiError = require('../../utils/ApiError');

const createJournalTransactionDetail = async (datas = [], site) => {
  if (datas.length > 0) {
    return JournalTransactionDetail.insertMany(datas.map((data) => ({ ...data, site })));
  }
  throw new ApiError(httpStatus.BAD_REQUEST, 'No data provided');
};

module.exports = {
  createJournalTransactionDetail,
};
